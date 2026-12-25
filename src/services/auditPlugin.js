const { isDeepStrictEqual } = require('util')
const auditContext = require('./auditContext')

const auditModelName = 'ActivityLog'
const secretField = /(password|token|secret|credential|authorization|cookie|api.?key|private.?key|salt)/i

const isEmbeddedDocument = document =>
	typeof document.ownerDocument === 'function' && document.ownerDocument() !== document

const isPlainObject = value =>
	value !== null &&
	typeof value === 'object' &&
	!Array.isArray(value) &&
	!(value instanceof Date) &&
	!Buffer.isBuffer(value) &&
	!value._bsontype

const sanitize = (value, key) => {
	if (key && secretField.test(key)) return undefined
	if (value === null || typeof value !== 'object') return value
	if (value instanceof Date || Buffer.isBuffer(value) || value._bsontype) return value
	if (Array.isArray(value)) return value.map(item => sanitize(item)).filter(item => item !== undefined)

	return Object.entries(value).reduce((safe, [childKey, childValue]) => {
		const safeValue = sanitize(childValue, childKey)
		if (safeValue !== undefined) safe[childKey] = safeValue
		return safe
	}, {})
}

const isSecretPath = path => path.split('.').some(part => secretField.test(part))

const collectChanges = (before, after, documentId, path = '') => {
	if (isPlainObject(before) && isPlainObject(after)) {
		const keys = new Set([...Object.keys(before), ...Object.keys(after)])
		return [...keys].flatMap(key => {
			if (key === '_id' || key === '__v') return []
			return collectChanges(before[key], after[key], documentId, path ? `${path}.${key}` : key)
		})
	}

	if (!path || isDeepStrictEqual(before, after)) return []
	if (isSecretPath(path)) {
		return [{ documentId: String(documentId), field: path, redacted: true }]
	}
	return [
		{
			documentId: String(documentId),
			field: path,
			before: sanitize(before),
			after: sanitize(after)
		}
	]
}

const getCount = result => {
	if (!result) return 0
	return result.nModified ?? result.modifiedCount ?? result.deletedCount ?? result.n ?? 1
}

const getUpsertedIds = result => {
	if (!result) return []
	if (result.upsertedId != null) return [result.upsertedId]
	return (result.upserted || []).map(item => item._id || item)
}

const getSnapshot = (document, documentId) => {
	const safeDocument = sanitize(document)
	if (safeDocument && typeof safeDocument === 'object') {
		delete safeDocument._id
		delete safeDocument.__v
	}
	return { documentId: String(documentId), document: safeDocument }
}

const recordWrite = (details, next) => {
	if (details.model === auditModelName) return next()

	const context = auditContext.getContext()
	const ActivityLog = require('../models/activityLog')
	ActivityLog.create({
		actorId: context.actorId,
		actorUsername: context.actorUsername,
		method: context.method,
		...details
	}).then(() => next(), next)
}

const findDocuments = (model, filter, single) => {
	const query = single ? model.findOne(filter) : model.find(filter)
	return query.lean().exec()
}

const recordQueryWrite = async (query, action, result, next) => {
	try {
		const beforeDocuments = query._auditBeforeDocuments || []
		const model = query.model
		const isDelete = action === 'delete' || action === 'deleteMany'
		const ids = [...beforeDocuments.map(document => document._id), ...getUpsertedIds(result)]
		if (!isDelete && !ids.length && result?._id) ids.push(result._id)
		const afterDocuments = isDelete || !ids.length
			? []
			: await findDocuments(model, { _id: { $in: ids } }, false)
		const beforeById = new Map(beforeDocuments.map(document => [String(document._id), document]))
		const changes = afterDocuments.flatMap(document =>
			collectChanges(beforeById.get(String(document._id)), document, document._id)
		)
		const snapshots = isDelete
			? beforeDocuments.map(document => getSnapshot(document, document._id))
			: afterDocuments
					.filter(document => !beforeById.has(String(document._id)))
					.map(document => getSnapshot(document, document._id))

		recordWrite(
			{
				action,
				model: model.modelName,
				documentId: ids.length === 1 ? String(ids[0]) : undefined,
				documentIds: ids.map(String),
				fields: [...new Set(changes.map(change => change.field))],
				changes,
				snapshots,
				affectedCount: getCount(result)
			},
			next
		)
	} catch (error) {
		next(error)
	}
}

const captureQueryBefore = single => function (next) {
	findDocuments(this.model, this.getQuery(), single)
		.then(documents => {
			this._auditBeforeDocuments = documents ? (Array.isArray(documents) ? documents : [documents]) : []
			next()
		}, next)
}

module.exports = schema => {
	schema.pre('save', function (next) {
		const document = this
		if (isEmbeddedDocument(document)) return next()

		const save = before => {
			document.$locals.auditBefore = before
			document.$locals.auditWrite = {
				action: document.isNew ? 'insert' : 'update'
			}
			next()
		}

		if (document.isNew) return save(null)
		document.constructor.findById(document._id).lean().exec().then(save, next)
	})

	schema.post('save', function (document, next) {
		if (isEmbeddedDocument(document)) return next()

		const before = document.$locals.auditBefore
		const after = document.toObject({ depopulate: true, getters: false, virtuals: false })
		const changes = document.$locals.auditWrite.action === 'insert'
			? []
			: collectChanges(before, after, document._id)
		recordWrite(
			{
				action: document.$locals.auditWrite.action,
				model: document.constructor.modelName,
				documentId: String(document._id),
				fields: [...new Set(changes.map(change => change.field))],
				changes,
				snapshots: document.$locals.auditWrite.action === 'insert'
					? [getSnapshot(after, document._id)]
					: [],
				affectedCount: 1
			},
			next
		)
	})

	for (const [operation, action, single] of [
		['findOneAndUpdate', 'update', true],
		['findOneAndReplace', 'replace', true],
		['update', 'update', true],
		['updateOne', 'update', true],
		['updateMany', 'updateMany', false],
		['replaceOne', 'replace', true],
		['findOneAndDelete', 'delete', true],
		['remove', 'deleteMany', false],
		['deleteOne', 'delete', true],
		['deleteMany', 'deleteMany', false]
	]) {
		schema.pre(operation, captureQueryBefore(single))
		schema.post(operation, function (result, next) {
			recordQueryWrite(this, action, result, next)
		})
	}

	schema.post('insertMany', function (documents, next) {
		const docs = Array.isArray(documents) ? documents : []
		const snapshots = docs.map(document =>
			getSnapshot(document.toObject({ depopulate: true, getters: false, virtuals: false }), document._id)
		)
		recordWrite(
			{
				action: 'insertMany',
				model: this.modelName,
				documentIds: docs.map(document => String(document._id)),
				fields: docs.length
					? Object.keys(docs[0].toObject()).filter(field => field !== '_id' && !secretField.test(field))
					: [],
				snapshots,
				affectedCount: docs.length
			},
			next
		)
	})
}
