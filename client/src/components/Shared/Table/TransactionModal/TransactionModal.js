import Button from 'react-bootstrap/Button'
import Modal from 'react-bootstrap/Modal'
import { useTransactionForm } from '../../../../hooks/useForm'
import { TransactionFromFields } from '../../../Dashboard/TransactionForm/TransactionForm'
import { dateWithTime } from '../../../../utils'
import updateTransaction from '../../../../actions/updateTransaction'
import { useDispatch, useSelector } from 'react-redux'
import { RadioGroup } from '../../Form/formFields'

function TransactionModal({ show, handleClose, transaction }) {
	const dispatch = useDispatch()
	const userCategories = useSelector(state => state.user.data.categories)
	const { state, setInput } = useTransactionForm(
		{
			categoryType: transaction.type,
			category: transaction.category,
			amount: transaction.amount,
			comment: transaction.comment,
			date: new Date(transaction.date)
		},
		{
			autoSetCategory: false
		}
	)

	function onCategoryTypeChange(id, value) {
		setInput(id, value)
		if (!userCategories[value].includes(state.category)) {
			setInput('category', userCategories[value][0])
		}
	}

	function onSubmit(event) {
		event.preventDefault()
		const { categoryType, category, amount, comment, date } = state
		dispatch(
			updateTransaction({
				_id: transaction._id,
				type: categoryType,
				category,
				amount,
				comment,
				date: dateWithTime(date, transaction.date)
			})
		)
		handleClose()
	}

	return (
		<Modal show={show} onHide={handleClose}>
			<Modal.Header>
				<Modal.Title>Edit transaction</Modal.Title>
			</Modal.Header>
			<form id='modal-transaction-form' onSubmit={onSubmit}>
				<div className='transaction-type-selector'>
					<RadioGroup id='categoryType' value={state.categoryType} values={['income', 'expense']} onChange={onCategoryTypeChange} />
				</div>
				<TransactionFromFields state={state} setInput={setInput} />
				<Modal.Body></Modal.Body>
				<Modal.Footer>
					<Button variant='secondary' onClick={handleClose}>
						Close
					</Button>
					<Button variant='primary form-submit' type='submit'>
						Save Changes
					</Button>
				</Modal.Footer>
			</form>
		</Modal>
	)
}

export default TransactionModal
