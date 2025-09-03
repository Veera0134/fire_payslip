const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const dotenv = require('dotenv');

// Load environment variables from .env file
dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// PostgreSQL connection configuration
const pool = new Pool({
    user: process.env.DB_USER || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'payslip_db',
    password: process.env.DB_PASSWORD || 'Veera@0134',
    port: process.env.DB_PORT || 5432,
});

// Initialize database schema
async function initializeDatabase() {
    try {
        await pool.query(`
           CREATE TABLE IF NOT EXISTS payslips (
    id SERIAL PRIMARY KEY,
    employee_name VARCHAR(30) NOT NULL,
    employee_id VARCHAR(7) NOT NULL,
    email_id VARCHAR(255) NOT NULL,
    working_days INTEGER NOT NULL CHECK (working_days >= 1 AND working_days <= 31),
    date_of_joining DATE NOT NULL,
    payroll_month DATE NOT NULL,
    bank_name VARCHAR(255) NOT NULL,
    account_number VARCHAR(18) NOT NULL,
    ifsc_code VARCHAR(11) NOT NULL,
    uan_number VARCHAR(12) NOT NULL,
    pan_number VARCHAR(10) NOT NULL,
    pf_number VARCHAR(22) NOT NULL,
    esic_number VARCHAR(17) NOT NULL,
    total_earnings DECIMAL(10,2) NOT NULL CHECK (total_earnings >= 0),
    total_deductions DECIMAL(10,2) NOT NULL CHECK (total_deductions >= 0),
    net_pay DECIMAL(10,2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS earnings (
    id SERIAL PRIMARY KEY,
    payslip_id INTEGER REFERENCES payslips(id) ON DELETE CASCADE,
    description VARCHAR(255) NOT NULL,
    amount DECIMAL(10,2) NOT NULL CHECK (amount >= 0)
);

CREATE TABLE IF NOT EXISTS deductions (
    id SERIAL PRIMARY KEY,
    payslip_id INTEGER REFERENCES payslips(id) ON DELETE CASCADE,
    description VARCHAR(255) NOT NULL,
    amount DECIMAL(10,2) NOT NULL CHECK (amount >= 0)
);
        `);
        console.log('Database schema initialized successfully');
    } catch (err) {
        console.error('Error initializing database:', err);
    }
}

// Call initializeDatabase when the server starts
initializeDatabase();

// API endpoint to save payslip
app.post('/api/payslips', async (req, res) => {
    const {
        employeeName,
        employeeId,
        emailId,
        workingDays,
        dateOfJoining,
        payrollMonth,
        bankDetails: { bankName, accountNumber, ifscCode } = {},
        governmentIds: { uanNumber, panNumber, pfNumber, esicNumber } = {},
        earnings = [],
        deductions = [],
        totals: { totalEarnings, totalDeductions, netPay } = {},
    } = req.body;

    // Server-side validation
    try {
        const missingFields = [];
        if (!employeeName) missingFields.push('employeeName');
        if (!employeeId) missingFields.push('employeeId');
        if (!emailId) missingFields.push('emailId');
        if (!workingDays) missingFields.push('workingDays');
        if (!dateOfJoining) missingFields.push('dateOfJoining');
        if (!payrollMonth) missingFields.push('payrollMonth');
        if (!bankName) missingFields.push('bankDetails.bankName');
        if (!accountNumber) missingFields.push('bankDetails.accountNumber');
        if (!ifscCode) missingFields.push('bankDetails.ifscCode');
        if (!uanNumber) missingFields.push('governmentIds.uanNumber');
        if (!panNumber) missingFields.push('governmentIds.panNumber');
        if (!pfNumber) missingFields.push('governmentIds.pfNumber');
        if (!esicNumber) missingFields.push('governmentIds.esicNumber');
        if (!Array.isArray(earnings) || earnings.length === 0) missingFields.push('earnings');
        if (!Array.isArray(deductions) || deductions.length === 0) missingFields.push('deductions');
        if (totalEarnings === undefined) missingFields.push('totals.totalEarnings');
        if (totalDeductions === undefined) missingFields.push('totals.totalDeductions');
        if (netPay === undefined) missingFields.push('totals.netPay');

        if (missingFields.length > 0) {
            return res.status(400).json({ error: `Missing required fields: ${missingFields.join(', ')}` });
        }

        // Validate data formats
        if (!/^[a-zA-Z]+(?:\s[a-zA-Z]+)*$/.test(employeeName) || employeeName.length < 2) {
            return res.status(400).json({ error: 'Invalid employee name' });
        }
        if (!/^[A-Z0-9]{1,7}$/.test(employeeId)) {
            return res.status(400).json({ error: 'Invalid employee ID' });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailId)) {
            return res.status(400).json({ error: 'Invalid email address' });
        }
        if (workingDays < 1 || workingDays > 31) {
            return res.status(400).json({ error: 'Working days must be between 1 and 31' });
        }
        const dateOfJoiningDate = new Date(dateOfJoining);
        const minJoiningDate = new Date('1980-01-01');
        const today = new Date();
        if (isNaN(dateOfJoiningDate) || dateOfJoiningDate < minJoiningDate || dateOfJoiningDate > today) {
            return res.status(400).json({ error: 'Invalid date of joining' });
        }
        const payrollMonthDate = new Date(payrollMonth);
        const minPayrollMonth = new Date('2005-01-01');
        if (isNaN(payrollMonthDate) || payrollMonthDate < minPayrollMonth || payrollMonthDate > today) {
            return res.status(400).json({ error: 'Invalid payroll month' });
        }
        if (!/^[a-zA-Z\s]+$/.test(bankName) || bankName.length < 2) {
            return res.status(400).json({ error: 'Invalid bank name' });
        }
        if (!/^\d{10,18}$/.test(accountNumber)) {
            return res.status(400).json({ error: 'Invalid account number' });
        }
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
            return res.status(400).json({ error: 'Invalid IFSC code' });
        }
        if (!/^\d{12}$/.test(uanNumber)) {
            return res.status(400).json({ error: 'Invalid UAN number' });
        }
        if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
            return res.status(400).json({ error: 'Invalid PAN number' });
        }
        if (!/^[A-Z0-9]{12,22}$/.test(pfNumber)) {
            return res.status(400).json({ error: 'Invalid PF number' });
        }
        if (!/^[A-Z0-9]{10,17}$/.test(esicNumber)) {
            return res.status(400).json({ error: 'Invalid ESIC number' });
        }

        // Validate earnings and deductions arrays
        for (const earning of earnings) {
            if (!earning.description || typeof earning.amount !== 'number' || earning.amount < 0) {
                return res.status(400).json({ error: `Invalid earning entry: ${JSON.stringify(earning)}` });
            }
            if (earning.description === 'Basic Salary' && earning.amount <= 0) {
                return res.status(400).json({ error: 'Basic salary must be positive' });
            }
        }
        for (const deduction of deductions) {
            if (!deduction.description || typeof deduction.amount !== 'number' || deduction.amount < 0) {
                return res.status(400).json({ error: `Invalid deduction entry: ${JSON.stringify(deduction)}` });
            }
        }

        // Recalculate totals to ensure consistency
        const calculatedTotalEarnings = earnings.reduce((sum, e) => sum + e.amount, 0);
        const calculatedTotalDeductions = deductions.reduce((sum, d) => sum + d.amount, 0);
        const calculatedNetPay = calculatedTotalEarnings - calculatedTotalDeductions;

        if (
            Math.abs(calculatedTotalEarnings - totalEarnings) > 0.01 ||
            Math.abs(calculatedTotalDeductions - totalDeductions) > 0.01 ||
            Math.abs(calculatedNetPay - netPay) > 0.01
        ) {
            return res.status(400).json({ error: 'Total earnings, deductions, or net pay mismatch' });
        }

        // Start a transaction
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            // Insert into payslips table
            const payslipQuery = `
                INSERT INTO payslips (
                    employee_name, employee_id, email_id, working_days, date_of_joining, payroll_month,
                    bank_name, account_number, ifsc_code, uan_number, pan_number, pf_number, esic_number,
                    total_earnings, total_deductions, net_pay
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
                RETURNING id;
            `;
            const payslipValues = [
                employeeName,
                employeeId,
                emailId,
                workingDays,
                dateOfJoining,
                payrollMonth,
                bankName,
                accountNumber,
                ifscCode,
                uanNumber,
                panNumber,
                pfNumber,
                esicNumber,
                totalEarnings,
                totalDeductions,
                netPay,
            ];
            const payslipResult = await client.query(payslipQuery, payslipValues);
            const payslipId = payslipResult.rows[0].id;

            // Insert earnings
            for (const earning of earnings) {
                const earningQuery = `
                    INSERT INTO earnings (payslip_id, description, amount)
                    VALUES ($1, $2, $3);
                `;
                await client.query(earningQuery, [payslipId, earning.description, earning.amount]);
            }

            // Insert deductions
            for (const deduction of deductions) {
                const deductionQuery = `
                    INSERT INTO deductions (payslip_id, description, amount)
                    VALUES ($1, $2, $3);
                `;
                await client.query(deductionQuery, [payslipId, deduction.description, deduction.amount]);
            }

            await client.query('COMMIT');
            res.status(201).json({ id: payslipId, message: 'Payslip saved successfully' });
        } catch (err) {
            await client.query('ROLLBACK');
            console.error('Error saving payslip:', err);
            res.status(500).json({ error: 'Internal server error' });
        } finally {
            client.release();
        }
    } catch (err) {
        console.error('Error processing request:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});
app.get('/api/payslips/:id', async (req, res) => {
    try {
        const payslipResult = await pool.query('SELECT * FROM payslips WHERE id = $1', [req.params.id]);
        if (payslipResult.rows.length === 0) {
            return res.status(404).json({ error: 'Payslip not found' });
        }
        const earningsResult = await pool.query('SELECT description, amount FROM earnings WHERE payslip_id = $1', [req.params.id]);
        const deductionsResult = await pool.query('SELECT description, amount FROM deductions WHERE payslip_id = $1', [req.params.id]);
        res.json({
            ...payslipResult.rows[0],
            earnings: earningsResult.rows,
            deductions: deductionsResult.rows,
        });
    } catch (err) {
        console.error('Error retrieving payslip:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Start the server
app.listen(port, () => {
    console.log(`Server running on port ${port}`);
});