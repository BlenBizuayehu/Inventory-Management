// server.js - loads configuration, connects to MongoDB and starts the HTTP server.
const dotenv = require('dotenv');
dotenv.config();

const connectDB = require('./config/DB');

const missing = ['MONGO_URI', 'JWT_SECRET'].filter(name => !process.env[name]);
if (missing.length) {
  console.error(`Missing required environment variable(s): ${missing.join(', ')}. See .env.example.`);
  process.exit(1);
}

const app = require('./app');

const PORT = process.env.PORT || 5000;

const start = async () => {
  await connectDB();
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

start();
