const Service = require('../models/Service');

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
    const { name, description, durationMinutes, price } = req.body;
    if (!name || !durationMinutes || price === undefined) {
      return res.status(400).json({ message: 'name, durationMinutes and price are required' });
    }

    const service = await Service.create({
      barber: req.user._id,
      name,
      description: description || '',
      durationMinutes,
      price,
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

    ['name', 'description', 'durationMinutes', 'price', 'isActive'].forEach((key) => {
      if (req.body[key] !== undefined) service[key] = req.body[key];
    });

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
