const express = require('express');
const cors = require('cors');
require('dotenv').config();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const app = express();
const port = process.env.PORT || 5000;

// CORS Middleware
app.use(cors({
  origin: 'http://localhost:3000',
  credentials: true
}));

// Other middleware
app.use(express.json());

// JWT Secret
const JWT_SECRET = process.env.JWT_SECRET || 'your-fallback-super-secret-key-change-in-production';

// Function to ensure admin user exists
const ensureAdminUser = async () => {
  try {
    const adminEmail = 'admin@kingtechs.in';
    const adminPassword = 'KinG@2025';
    const adminName = 'System Administrator';

    // Check if admin user already exists
    const existingAdmin = await prisma.user.findUnique({
      where: { email: adminEmail }
    });

    // Hash the password
    const passwordHash = await bcrypt.hash(adminPassword, 12);

    if (existingAdmin) {
      // Update existing admin user
      await prisma.user.update({
        where: { email: adminEmail },
        data: {
          passwordHash: passwordHash,
          role: 'admin',
          name: adminName
        }
      });
      console.log('Admin user updated successfully');
    } else {
      // Create new admin user
      await prisma.user.create({
        data: {
          email: adminEmail,
          name: adminName,
          passwordHash: passwordHash,
          role: 'admin'
        }
      });
      console.log('Admin user created successfully');
    }
  } catch (error) {
    console.error('Error ensuring admin user:', error);
  }
};

// Call this function when server starts
ensureAdminUser();

// Authentication Middleware
const authenticateToken = (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Access token required.' });
    }

    jwt.verify(token, JWT_SECRET, (err, decoded) => {
      if (err) {
        return res.status(403).json({ error: 'Invalid or expired token.' });
      }

      req.user = decoded;
      next();
    });

  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({ error: 'Authentication failed.' });
  }
};

// Admin Middleware
const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

// Test route
app.get('/', (req, res) => {
  res.json({ message: 'Engage365 API is running!' });
});

// Test route with DB check
app.get('/api/test', async (req, res) => {
  try {
    const allUsers = await prisma.user.findMany();
    res.json({ message: 'DB Connection Successful!', users: allUsers });
  } catch (error) {
    res.status(500).json({ error: 'DB Connection Failed!', details: error.message });
  }
});

// USER REGISTRATION ENDPOINT
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, name, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: email }
    });

    if (existingUser) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }

    // Hash the password
    const passwordHash = await bcrypt.hash(password, 12);

    // Determine role - admin@kingtechs.in gets admin role
    const role = email === 'admin@kingtechs.in' ? 'admin' : 'user';

    // Create new user
    const newUser = await prisma.user.create({
      data: {
        email: email,
        name: name,
        passwordHash: passwordHash,
        role: role
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true
      }
    });

    // Create JWT token
    const token = jwt.sign(
      { 
        userId: newUser.id,
        email: newUser.email,
        role: newUser.role
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.status(201).json({
      message: 'User created successfully!',
      token: token,
      user: newUser
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error during registration.' });
  }
});

// USER LOGIN ENDPOINT
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // Find user by email
    const user = await prisma.user.findUnique({
      where: { email: email }
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Compare provided password with stored hash
    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Create JWT token
    const token = jwt.sign(
      { 
        userId: user.id,
        email: user.email,
        role: user.role
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Success response with token
    res.status(200).json({
      message: 'Login successful!',
      token: token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error during login.' });
  }
});

// ADMIN DASHBOARD DATA ENDPOINT
app.get('/api/admin/dashboard-data', authenticateToken, requireAdmin, async (req, res) => {
  try {
    // Get all users
    const allUsers = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        _count: {
          select: { leads: true }
        }
      }
    });

    // Get all leads
    const allLeads = await prisma.lead.findMany({
      include: {
        user: {
          select: { name: true, email: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Calculate stats
    const totalLeads = allLeads.length;
    const totalUsers = allUsers.length;
    const activeLeads = allLeads.filter(lead => 
      ['New', 'Contacted'].includes(lead.status)
    ).length;
    const conversionRate = totalLeads > 0 ? 
      (allLeads.filter(lead => lead.status === 'Qualified').length / totalLeads * 100).toFixed(1) : 0;

    res.json({
      stats: {
        totalLeads,
        totalUsers,
        activeLeads,
        conversionRate,
        newLeadsThisWeek: allLeads.filter(lead => 
          new Date(lead.createdAt) > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
        ).length
      },
      recentLeads: allLeads.slice(0, 10),
      users: allUsers,
      activities: []
    });

  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ error: 'Failed to fetch admin data' });
  }
});

// GET ALL USERS (ADMIN ONLY)
app.get('/api/admin/users', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        _count: {
          select: { leads: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ users });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// CREATE EMPLOYEE USER (ADMIN ONLY)
app.post('/api/admin/users', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { email, name, password } = req.body;

    if (!email || !name || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const newUser = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        role: 'user'
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true
      }
    });

    res.status(201).json({
      message: 'Employee created successfully',
      user: newUser
    });

  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Failed to create employee' });
  }
});

// ASSIGN LEAD TO USER (ADMIN ONLY)
app.put('/api/admin/leads/:id/assign', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { userId } = req.body;
    const leadId = parseInt(req.params.id);

    const lead = await prisma.lead.update({
      where: { id: leadId },
      data: { userId },
      include: {
        user: {
          select: { name: true, email: true }
        }
      }
    });

    res.json({
      message: 'Lead assigned successfully',
      lead
    });

  } catch (error) {
    console.error('Assign lead error:', error);
    res.status(500).json({ error: 'Failed to assign lead' });
  }
});

// GET USER PERFORMANCE REPORT (ADMIN ONLY)
app.get('/api/admin/users/:id/report', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        leads: {
          include: {
            activities: true
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Calculate performance metrics
    const totalLeads = user.leads.length;
    const convertedLeads = user.leads.filter(lead => lead.status === 'Qualified').length;
    const conversionRate = totalLeads > 0 ? (convertedLeads / totalLeads * 100).toFixed(1) : 0;
    const totalCalls = user.leads.reduce((sum, lead) => sum + (lead.activities?.length || 0), 0);

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      },
      performance: {
        totalLeads,
        convertedLeads,
        conversionRate,
        totalCalls,
        activeLeads: user.leads.filter(lead => ['New', 'Contacted'].includes(lead.status)).length
      },
      recentLeads: user.leads.slice(0, 5)
    });

  } catch (error) {
    console.error('User report error:', error);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

// CREATE A NEW LEAD (PROTECTED ROUTE)
app.post('/api/leads', authenticateToken, async (req, res) => {
  try {
    const { firstName, lastName, email, phone, source, status } = req.body;

    if (!firstName || !lastName || !email) {
      return res.status(400).json({ error: 'First name, last name, and email are required.' });
    }

    // Create new lead linked to the authenticated user
    const newLead = await prisma.lead.create({
      data: {
        firstName: firstName,
        lastName: lastName,
        email: email,
        phone: phone,
        source: source || 'Manual Entry',
        status: status || 'New',
        userId: req.user.userId,
      }
    });

    // Success response
    res.status(201).json({
      message: 'Lead created successfully!',
      lead: newLead
    });

  } catch (error) {
    console.error('Create lead error:', error);
    res.status(500).json({ error: 'Internal server error while creating lead.' });
  }
});

// GET ALL LEADS FOR LOGGED-IN USER (PROTECTED ROUTE)
app.get('/api/leads', authenticateToken, async (req, res) => {
  try {
    // Fetch leads only for this specific user
    const userLeads = await prisma.lead.findMany({
      where: { 
        userId: req.user.userId 
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // Success response
    res.status(200).json({
      message: 'Leads fetched successfully!',
      leads: userLeads,
      count: userLeads.length
    });

  } catch (error) {
    console.error('Get leads error:', error);
    res.status(500).json({ error: 'Internal server error while fetching leads.' });
  }
});

// Test endpoint to verify token works
app.get('/api/verify-token', authenticateToken, (req, res) => {
  res.json({ 
    message: 'Token is valid!', 
    user: req.user 
  });
});

// Start the server
app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});