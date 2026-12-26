// config/DB.js - MongoDB connection.
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const { connectOptions, reportIndexes } = require('../Services/indexService');

dotenv.config(); // load .env variables

const connectDB = async () => {
  try {
    // No automatic index builds in production (see Services/indexService.connectOptions).
    await mongoose.connect(process.env.MONGO_URI, connectOptions());
    console.log('MongoDB Atlas connected');
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
    process.exit(1);
  }
  if (process.env.NODE_ENV === 'production') {
    reportIndexes().catch((err) => console.warn(`WARNING: could not check database indexes: ${err.message}`));
  }
};

module.exports = connectDB;
