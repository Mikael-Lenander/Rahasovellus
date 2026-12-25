const mongoose = require('mongoose')

const activityLogSchema = new mongoose.Schema(
	{
		actorId: String,
		actorUsername: String,
		method: String,
		action: {
			type: String,
			required: true
		},
		model: {
			type: String,
			required: true
		},
		documentId: String,
		documentIds: [String],
		fields: [String],
		changes: [
			{
				documentId: String,
				field: String,
				redacted: Boolean,
				before: mongoose.Schema.Types.Mixed,
				after: mongoose.Schema.Types.Mixed
			}
		],
		snapshots: [
			{
				documentId: String,
				document: mongoose.Schema.Types.Mixed
			}
		],
		affectedCount: Number,
		createdAt: {
			type: Date,
			default: Date.now
		}
	},
	{
		collection: 'activitylogs',
		versionKey: false
	}
)

activityLogSchema.index({ createdAt: -1 })

module.exports = mongoose.model('ActivityLog', activityLogSchema)
