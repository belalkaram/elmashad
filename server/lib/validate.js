class ValidationError extends Error {
  constructor(message, fields = {}) {
    super(message);
    this.status = 422;
    this.code = 'VALIDATION';
    this.fields = fields;
  }
}

function fail(fields, message = 'بيانات غير صالحة') {
  throw new ValidationError(message, fields);
}

function requireString(val, field, { min = 1, max = 500, label } = {}) {
  const name = label || field;
  if (typeof val !== 'string') fail({ [field]: `${name} مطلوب` });
  const trimmed = val.trim();
  if (trimmed.length < min) fail({ [field]: `${name} مطلوب` });
  if (trimmed.length > max) fail({ [field]: `${name} طويل جدًا (الحد الأقصى ${max})` });
  return trimmed;
}

function optionalString(val, field, { max = 500 } = {}) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val !== 'string') fail({ [field]: `${field} يجب أن يكون نصًا` });
  const trimmed = val.trim();
  if (trimmed.length > max) fail({ [field]: `${field} طويل جدًا (الحد الأقصى ${max})` });
  return trimmed;
}

function requireNumber(val, field, { min = -Infinity, max = Infinity, integer = false, label } = {}) {
  const name = label || field;
  const n = Number(val);
  if (val === '' || val === null || val === undefined || !Number.isFinite(n)) {
    fail({ [field]: `${name} يجب أن يكون رقمًا صالحًا` });
  }
  if (integer && !Number.isInteger(n)) {
    fail({ [field]: `${name} يجب أن يكون رقمًا صحيحًا` });
  }
  if (n < min) fail({ [field]: `${name} يجب أن يكون ${min} على الأقل` });
  if (n > max) fail({ [field]: `${name} يجب ألا يتجاوز ${max}` });
  return n;
}

function requirePositiveNumber(val, field, opts = {}) {
  const n = requireNumber(val, field, { ...opts, min: 0 });
  if (n <= 0) fail({ [field]: `${opts.label || field} يجب أن يكون أكبر من صفر` });
  return n;
}

function requireEnum(val, field, allowed, label) {
  if (!allowed.includes(val)) {
    fail({ [field]: `قيمة غير مسموحة لـ ${label || field}` });
  }
  return val;
}

function requireArray(val, field, { min = 1, max = 500 } = {}) {
  if (!Array.isArray(val) || val.length < min) {
    fail({ [field]: `${field} يجب أن يحتوي على عنصر واحد على الأقل` });
  }
  if (val.length > max) {
    fail({ [field]: `${field} تجاوز الحد الأقصى (${max})` });
  }
  return val;
}

module.exports = {
  ValidationError,
  fail,
  requireString,
  optionalString,
  requireNumber,
  requirePositiveNumber,
  requireEnum,
  requireArray,
};
