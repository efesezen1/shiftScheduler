const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

const router = express.Router();

// GET /api/time-off-requests
router.get('/', (req, res) => {
  const query = req.query.employee_id
    ? db.prepare('SELECT * FROM time_off_requests WHERE employee_id = ?').all(req.query.employee_id)
    : db.prepare('SELECT * FROM time_off_requests').all();
  res.json(query);
});

// GET /api/time-off-requests/:id
router.get('/:id', (req, res) => {
  const record = db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Time-off request not found' });
  res.json(record);
});

// POST /api/time-off-requests
router.post('/', (req, res) => {
  const { employee_id, start_date, end_date, status } = req.body;

  if (!employee_id || !start_date || !end_date) {
    return res.status(400).json({ error: 'Missing required fields: employee_id, start_date, end_date' });
  }
  if (end_date < start_date) {
    return res.status(400).json({ error: 'end_date must be on or after start_date' });
  }

  const requestedStatus = status || 'Pending';
  if (!['Approved', 'Pending'].includes(requestedStatus)) {
    return res.status(400).json({ error: 'status must be Approved or Pending' });
  }

  const employee = db.prepare('SELECT id FROM employees WHERE id = ?').get(employee_id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const id = uuidv4();
  db.prepare(`
    INSERT INTO time_off_requests (id, employee_id, start_date, end_date, status)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, employee_id, start_date, end_date, requestedStatus);

  res.status(201).json(db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(id));
});

// PUT /api/time-off-requests/:id
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Time-off request not found' });

  const start_date = req.body.start_date ?? existing.start_date;
  const end_date   = req.body.end_date   ?? existing.end_date;
  const status     = req.body.status     ?? existing.status;

  if (end_date < start_date) {
    return res.status(400).json({ error: 'end_date must be on or after start_date' });
  }
  if (!['Approved', 'Pending'].includes(status)) {
    return res.status(400).json({ error: 'status must be Approved or Pending' });
  }

  db.prepare(`
    UPDATE time_off_requests SET start_date = ?, end_date = ?, status = ? WHERE id = ?
  `).run(start_date, end_date, status, req.params.id);

  res.json(db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(req.params.id));
});

// DELETE /api/time-off-requests/:id
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Time-off request not found' });
  db.prepare('DELETE FROM time_off_requests WHERE id = ?').run(req.params.id);
  res.json({ message: 'Time-off request deleted', id: req.params.id });
});

module.exports = router;
