const router = require('express').Router()
const User = require('../models/user')
const Transaction = require('../models/transaction')
const bcrypt = require('bcryptjs')

router.get('/', async (req, res) => {
	const user = await User.findById(req.user._id).select('-password')
	if (!user) return res.status(404).json({ error: 'User not found' })
	res.json({ user })
})

router.put('/initCapital', (req, res) => {
	const { _id: userId } = req.user
	const { initCapital } = req.body
	const errorMessage = {
		message: 'Updating initial capital failed',
		success: false
	}
	User.findById(userId, (err, user) => {
		if (err) return res.json(errorMessage)
		user.initCapital = Number(initCapital)
		user.save((err, user) => {
			if (err) return res.json(errorMessage)
			console.log('Inital capital updated')
			res.json({
				message: 'Initial capital updated',
				success: true,
				data: user.initCapital
			})
		})
	})
})

router.put('/password', async (req, res) => {
	const { _id: userId, password: currentPassword } = req.user
	const { password } = req.body
	const errorMessage = { message: 'Updating password failed', success: false }
	try {
		const match = await bcrypt.compare(password, currentPassword)
		if (match)
			return res.json({
				message: 'This is your current password',
				success: false
			})
	} catch (error) {
		console.log(error)
		return res.json(errorMessage)
	}
	if (password.length < 6)
		return res.json({
			message: 'Password should be at least 6 characters long',
			success: false
		})
	User.findById(userId, async (err, user) => {
		if (err) return res.json(errorMessage)
		try {
			const hashedPassword = await bcrypt.hash(password, 10)
			user.password = hashedPassword
			user.save((err, user) => {
				if (err) return res.json(errorMessage)
				console.log('Password updated')
				res.send({ message: 'Password updated', success: true })
			})
		} catch (error) {
			console.log(error)
			res.json(errorMessage)
		}
	})
})

router.post('/category', (req, res) => {
	let { type, category } = req.body
	category = category[0].toUpperCase() + category.slice(1)
	const { _id: userId } = req.user
	User.findById(userId, (err, user) => {
		if (err) return console.log(err)
		user.categories[type].push(category)
		user.save((err, user) => {
			if (err) return console.log(err)
			console.log('Category added')
			res.json(user.categories)
		})
	})
})

router.delete('/category', async (req, res) => {
	const { category, type } = req.query
	const { _id: userId } = req.user
	if (!['income', 'expense'].includes(type) || typeof category !== 'string' || category.length === 0) {
		return res.status(400).json({ error: 'Invalid category or type' })
	}
	if (category === 'Other') return res.status(400).json({ error: 'The Other category cannot be deleted' })

	try {
		const user = await User.findById(userId)
		if (!user) return res.status(404).json({ error: 'User not found' })

		const categories = user.categories?.[type]
		if (!Array.isArray(categories)) {
			console.error(`User ${userId} has no ${type} categories`)
			return res.status(500).json({ error: 'User categories are unavailable' })
		}
		if (!categories.includes(category)) return res.status(404).json({ error: 'Category not found' })

		user.categories[type] = categories.filter(item => item !== category)
		await user.save()

		const transactionFilter = { userId: String(userId), type, category }
		const updatedTransactions = await Transaction.find(transactionFilter).select('_id')
		await Transaction.updateMany(transactionFilter, { $set: { category: 'Other' } })
		res.json({
			categories: user.categories,
			transactionIds: updatedTransactions.map(transaction => transaction._id)
		})
	} catch (error) {
		console.error('Deleting category failed:', error)
		res.status(500).json({ error: 'Deleting category failed' })
	}
})

module.exports = router
