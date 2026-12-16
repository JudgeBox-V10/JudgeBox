
function errorMiddleware(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  // Handle malformed JSON
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      message: "Invalid JSON request body",
    });
  }

  // Handle oversized request bodies
  if (err.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "Request body is too large",
    });
  }

  console.error(err);

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}

module.exports = errorMiddleware;
