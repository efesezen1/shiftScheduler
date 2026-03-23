const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

const router = express.Router();

// GET /api/availability
router.get('/', (req, res) => {
  const query = req.query.employee_id
    ? db.prepare('SELECT * FROM availability WHERE employee_id = ?').all(req.query.employee_id)
    : db.prepare('SELECT * FROM availability').all();
  res.json(query);
});

// GET /api/availability/:id
router.get('/:id', (req, res) => {
  const record = db.prepare('SELECT * FROM availability WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Availability record not found' });
  res.json(record);
});

// POST /api/availability
router.post('/', (req, res) => {
  const { employee_id, day_of_week, is_available } = req.body;

  if (!employee_id || day_of_week == null) {
    return res.status(400).json({ error: 'Missing required fields: employee_id, day_of_week' });
  }
  if (day_of_week < 0 || day_of_week > 6) {
    return res.status(400).json({ error: 'day_of_week must be 0 (Sunday) – 6 (Saturday)' });
  }

  const employee = db.prepare('SELECT id FROM employees WHERE id = ?').get(employee_id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const id = uuidv4();
  db.prepare(`
    INSERT INTO availability (id, employee_id, day_of_week, is_available)
    VALUES (?, ?, ?, ?)
  `).run(id, employee_id, day_of_week, is_available != null ? (is_available ? 1 : 0) : 1);

  res.status(201).json(db.prepare('SELECT * FROM availability WHERE id = ?').get(id));
});

// PUT /api/availability/:id
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM availability WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Availability record not found' });

  const day_of_week  = req.body.day_of_week  ?? existing.day_of_week;
  const is_available = req.body.is_available != null
    ? (req.body.is_available ? 1 : 0)
    : existing.is_available;

  if (day_of_week < 0 || day_of_week > 6) {
    return res.status(400).json({ error: 'day_of_week must be 0–6' });
  }

  db.prepare(`
    UPDATE availability SET day_of_week = ?, is_available = ? WHERE id = ?
  `).run(day_of_week, is_available, req.params.id);

  res.json(db.prepare('SELECT * FROM availability WHERE id = ?').get(req.params.id));
});

// DELETE /api/availability/:id
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM availability WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Availability record not found' });
  db.prepare('DELETE FROM availability WHERE id = ?').run(req.params.id);
  res.json({ message: 'Availability record deleted', id: req.params.id });
});

module.exports = router;
