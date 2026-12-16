// Strict boolean input: true/false or the strings "true"/"false".
// Returns undefined for anything else so callers can reject it, because
// Boolean("false") is true.
const parseBool = (value) => {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return undefined;
};

module.exports = parseBool;
