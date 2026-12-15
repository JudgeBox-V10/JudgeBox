const express = require('express');
const router = express.Router();
const pool = require('../config/database');

// Get all problems
router.get('/', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM problems ORDER BY id DESC'
        );

        res.json({
            success: true,
            problems: result.rows
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch problems'
        });
    }
});

// Get one problem
router.get('/:id', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM problems WHERE id = $1',
            [req.params.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Problem not found'
            });
        }

        res.json({
            success: true,
            problem: result.rows[0]
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch problem'
        });
    }
});

module.exports = router;
