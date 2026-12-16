const errorHandler = (err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Malformed JSON body' });
  }

  if (err.name === 'ValidationError') {
    const first = Object.values(err.errors || {})[0];
    return res.status(400).json({ message: first?.message || err.message });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Invalid ${err.path}` });
  }

  if (err.name === 'VersionError') {
    return res
      .status(409)
      .json({ message: 'This appointment was just changed by someone else. Refresh and try again.' });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      message:
        field === 'startTime' || field === 'date' || field === 'barber'
          ? 'This time slot is already booked'
          : `${field} already exists`,
    });
  }

  const status = err.statusCode || 500;
  if (status >= 500) console.error(err);
  return res.status(status).json({
    message:
      status >= 500 && process.env.NODE_ENV === 'production'
        ? 'Server error'
        : err.message || 'Server error',
  });
};

module.exports = errorHandler;
