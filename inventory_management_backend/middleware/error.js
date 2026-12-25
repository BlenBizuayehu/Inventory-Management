const ErrorResponse = require('../utils/errorResponse');

// Central JSON error handler. Server errors are logged but their details are not sent
// to the client.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let error = err;

  if (err.name === 'CastError') {
    error = new ErrorResponse(`Resource not found with id of ${err.value}`, 404);
  } else if (err.name === 'ValidationError') {
    error = new ErrorResponse(Object.values(err.errors).map(val => val.message).join(', '), 400);
  } else if (err.code === 11000) {
    error = new ErrorResponse('A record with this value already exists', 400);
  } else if (err.type === 'entity.parse.failed') {
    error = new ErrorResponse('Invalid JSON body', 400);
  }

  const status = error.statusCode || err.status || 500;
  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error(err.stack || err);
  }

  res.status(status).json({
    success: false,
    error: status >= 500 ? 'Server Error' : (error.message || 'Request failed'),
  });
};

module.exports = errorHandler;
