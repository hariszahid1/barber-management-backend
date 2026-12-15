require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');
const BarberProfile = require('./models/BarberProfile');
const Service = require('./models/Service');
const Appointment = require('./models/Appointment');

const defaultHours = [
  { day: 0, isOpen: false, openTime: '10:00', closeTime: '16:00' },
  { day: 1, isOpen: true, openTime: '09:00', closeTime: '18:00' },
  { day: 2, isOpen: true, openTime: '09:00', closeTime: '18:00' },
  { day: 3, isOpen: true, openTime: '09:00', closeTime: '18:00' },
  { day: 4, isOpen: true, openTime: '09:00', closeTime: '18:00' },
  { day: 5, isOpen: true, openTime: '09:00', closeTime: '19:00' },
  { day: 6, isOpen: true, openTime: '10:00', closeTime: '17:00' },
];

const seed = async () => {
  await connectDB();

  await Promise.all([
    Appointment.deleteMany({}),
    Service.deleteMany({}),
    BarberProfile.deleteMany({}),
    User.deleteMany({}),
  ]);

  const admin = await User.create({
    name: 'Admin User',
    email: 'admin@barber.com',
    password: 'password123',
    phone: '03000000000',
    role: 'admin',
  });

  const customer = await User.create({
    name: 'Ali Customer',
    email: 'customer@barber.com',
    password: 'password123',
    phone: '03001112222',
    role: 'customer',
  });

  const barber1 = await User.create({
    name: 'Hassan Ali',
    email: 'hassan@barber.com',
    password: 'password123',
    phone: '03003334444',
    role: 'barber',
  });

  const barber2 = await User.create({
    name: 'Usman Khan',
    email: 'usman@barber.com',
    password: 'password123',
    phone: '03005556666',
    role: 'barber',
  });

  await BarberProfile.create({
    user: barber1._id,
    shopName: 'Fade Factory',
    bio: 'Precision fades, classic cuts, and beard sculpting.',
    address: '12 Main Boulevard',
    city: 'Lahore',
    specialties: ['Fade', 'Beard Trim', 'Kids Cut'],
    slotDurationMinutes: 30,
    workingHours: defaultHours,
  });

  await BarberProfile.create({
    user: barber2._id,
    shopName: 'Crown & Comb',
    bio: 'Modern styles with a traditional touch.',
    address: '88 Blue Area',
    city: 'Islamabad',
    specialties: ['Haircut', 'Hot Towel Shave', 'Styling'],
    slotDurationMinutes: 30,
    workingHours: defaultHours,
  });

  const services1 = await Service.insertMany([
    {
      barber: barber1._id,
      name: 'Classic Haircut',
      description: 'Wash, cut, and style',
      durationMinutes: 30,
      price: 800,
    },
    {
      barber: barber1._id,
      name: 'Skin Fade',
      description: 'Clean fade with detail work',
      durationMinutes: 45,
      price: 1200,
    },
    {
      barber: barber1._id,
      name: 'Beard Trim',
      description: 'Shape and trim',
      durationMinutes: 20,
      price: 500,
    },
  ]);

  await Service.insertMany([
    {
      barber: barber2._id,
      name: 'Signature Cut',
      description: 'Consultation plus cut and style',
      durationMinutes: 40,
      price: 1500,
    },
    {
      barber: barber2._id,
      name: 'Hot Towel Shave',
      description: 'Traditional straight razor shave',
      durationMinutes: 30,
      price: 1000,
    },
  ]);

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  // Prefer a weekday if tomorrow is Sunday
  if (tomorrow.getDay() === 0) tomorrow.setDate(tomorrow.getDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);

  await Appointment.create({
    customer: customer._id,
    barber: barber1._id,
    service: services1[0]._id,
    date,
    startTime: '10:00',
    endTime: '10:30',
    status: 'confirmed',
    notes: 'Please keep it neat on the sides',
  });

  console.log('Seed completed successfully');
  console.log('Demo accounts (password: password123):');
  console.log(`  Admin:    ${admin.email}`);
  console.log(`  Customer: ${customer.email}`);
  console.log(`  Barber:   ${barber1.email}`);
  console.log(`  Barber:   ${barber2.email}`);

  await mongoose.connection.close();
  process.exit(0);
};

seed().catch(async (err) => {
  console.error(err);
  await mongoose.connection.close();
  process.exit(1);
});
