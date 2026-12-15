require('dotenv').config();

const express = require('express');
const cors = require('cors');
const pool = require('./config/database');
const problemsRouter = require('./routes/problems');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// API routes
app.use('/api/problems', problemsRouter);

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'JudgeBox backend is running'
    });
});

// Database check
app.get('/api/db-test', async (req, res) => {
    try {
        const result = await pool.query('SELECT NOW()');

        res.json({
            success: true,
            message: 'Database connected successfully',
            time: result.rows[0].now
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            success: false,
            message: 'Database connection failed'
        });
    }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`JudgeBox backend running on port ${PORT}`);
});
