// server.js - loads configuration, connects to MongoDB and starts the HTTP server.
const dotenv = require('dotenv');
dotenv.config();

const mongoose = require('mongoose');
const connectDB = require('./config/DB');
const { isDemoMode, assertDemoDatabase } = require('./config/demo');

const missing = ['MONGO_URI', 'JWT_SECRET'].filter(name => !process.env[name]);
if (missing.length) {
  console.error(`Missing required environment variable(s): ${missing.join(', ')}. See .env.example.`);
  process.exit(1);
}

const app = require('./app');

const PORT = process.env.PORT || 5000;

const start = async () => {
  await connectDB();
  // A demo deployment only ever runs against a dedicated demo database.
  try {
    assertDemoDatabase(mongoose.connection.name);
  } catch (err) {
    console.error(err.message);
    await mongoose.disconnect();
    process.exit(1);
  }
  if (isDemoMode()) console.log(`Live demo mode: database "${mongoose.connection.name}".`);
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

start();
