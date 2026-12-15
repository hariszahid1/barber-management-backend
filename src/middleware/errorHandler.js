const errorHandler = (err, req, res, next) => {
  console.error(err);

  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      message:
        field === 'startTime' || field === 'date'
          ? 'This time slot is already booked'
          : `${field} already exists`,
    });
  }

  const status = err.statusCode || 500;
  return res.status(status).json({
    message: err.message || 'Server error',
  });
};

module.exports = errorHandler;
