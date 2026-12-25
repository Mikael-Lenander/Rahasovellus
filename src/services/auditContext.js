const { AsyncLocalStorage } = require('async_hooks')

const storage = new AsyncLocalStorage()

const runForRequest = (req, res, next) => {
	storage.run(
		{
			actorId: null,
			actorUsername: null,
			method: req.method
		},
		next
	)
}

const setActor = user => {
	const context = storage.getStore()
	if (!context || !user) return
	context.actorId = String(user._id)
	context.actorUsername = user.username
}

const getContext = () => storage.getStore() || {}

module.exports = { runForRequest, setActor, getContext }
