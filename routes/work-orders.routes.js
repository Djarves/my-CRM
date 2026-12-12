const express = require('express');
const router = express.Router();

const {
    getWorkOrders,
    createWorkOrderFromLead,
    createWalkInWorkOrder,
    addWorkOrderItem,
    deleteWorkOrderItem,
    updateWorkOrderStatus,
} = require('../controllers/work-orders.controller');

const authenticateToken = require('../middleware/auth');

router.use(authenticateToken);

router.get('/', getWorkOrders);
router.post('/from-lead/:leadId', createWorkOrderFromLead);
router.post('/', createWalkInWorkOrder);
router.post('/:id/items', addWorkOrderItem);
router.delete('/:id/items/:itemId', deleteWorkOrderItem);
router.patch('/:id', updateWorkOrderStatus);

module.exports = router;
