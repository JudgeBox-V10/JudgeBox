
const express = require("express");
const cors = require("cors");

const env = require("./config/env");
const routes = require("./routes");
const errorMiddleware = require("./middleware/error.middleware");

const app = express();

// CORS configuration
app.use(
  cors({
    origin: env.corsOrigin,
  })
);

// Parse incoming JSON requests with a size limit
app.use(express.json({ limit: env.bodyLimit }));

// Register API routes
app.use("/api", routes);

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
    path: req.originalUrl,
  });
});

// Centralized error handling
app.use(errorMiddleware);

module.exports = app;
