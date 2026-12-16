const Service = require('../models/Service');
const { logActivity } = require('../services/events');
const parseBool = require('../utils/parseBool');

const validate = (body, partial = false) => {
  const out = {};
  if (body.name !== undefined || !partial) {
    const name = String(body.name || '').trim();
    if (!name) return { error: 'Service name is required' };
    out.name = name.slice(0, 80);
  }
  if (body.description !== undefined) out.description = String(body.description).trim().slice(0, 300);
  if (body.durationMinutes !== undefined || !partial) {
    const d = Number(body.durationMinutes);
    if (!Number.isInteger(d) || d < 15 || d > 480) {
      return { error: 'Duration must be a whole number between 15 and 480 minutes' };
    }
    out.durationMinutes = d;
  }
  if (body.price !== undefined || !partial) {
    const p = Number(body.price);
    if (!Number.isFinite(p) || p < 0) return { error: 'Price must be zero or more' };
    out.price = p;
  }
  if (body.isActive !== undefined) {
    out.isActive = parseBool(body.isActive);
    if (out.isActive === undefined) return { error: 'isActive must be true or false' };
  }
  return { data: out };
};

exports.listMyServices = async (req, res, next) => {
  try {
    const services = await Service.find({ barber: req.user._id }).sort({ createdAt: -1 });
    return res.json({ services });
  } catch (error) {
    return next(error);
  }
};

exports.createService = async (req, res, next) => {
  try {
    const { data, error } = validate(req.body);
    if (error) return res.status(400).json({ message: error });

    const service = await Service.create({ ...data, barber: req.user._id });
    await logActivity(req.user, 'service.created', `${req.user.name} added service ${service.name}`, {
      entityType: 'Service',
      entityId: service._id,
    });
    return res.status(201).json({ service });
  } catch (error) {
    return next(error);
  }
};

exports.updateService = async (req, res, next) => {
  try {
    const service = await Service.findOne({ _id: req.params.id, barber: req.user._id });
    if (!service) return res.status(404).json({ message: 'Service not found' });

    const { data, error } = validate(req.body, true);
    if (error) return res.status(400).json({ message: error });
    Object.assign(service, data);
    await service.save();
    return res.json({ service });
  } catch (error) {
    return next(error);
  }
};

exports.deleteService = async (req, res, next) => {
  try {
    const service = await Service.findOneAndUpdate(
      { _id: req.params.id, barber: req.user._id },
      { isActive: false },
      { new: true }
    );
    if (!service) return res.status(404).json({ message: 'Service not found' });
    return res.json({ message: 'Service deactivated', service });
  } catch (error) {
    return next(error);
  }
};
