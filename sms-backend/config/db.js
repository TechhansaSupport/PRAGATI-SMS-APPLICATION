const mongoose = require('mongoose');

const connectDB = async () => {
    try {
        const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
        const conn = await mongoose.connect(uri, {
            maxPoolSize: 50,
            minPoolSize: 10,
            serverSelectionTimeoutMS: 5000,
            socketTimeoutMS: 45000,
        });
        console.log(`[DB] MongoDB Connected: ${conn.connection.host}`);
    } catch (error) {
        console.warn(`[DB WARNING] MongoDB Connection Error: ${error.message}`);
        console.warn(`[DB NOTE] Make sure local MongoDB is running (e.g. 'mongod' or MongoDB Service). Backend is still listening.`);
    }
};

module.exports = connectDB;
