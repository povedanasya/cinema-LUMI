const ROLES = {
  admin: 'Адміністратор',
  manager: 'Менеджер',
  cashier: 'Касир',
};

const PERMISSIONS = {
  'dashboard': ['admin', 'manager', 'cashier'],
  'bookings': ['admin', 'manager', 'cashier'],
  'screenings.view': ['admin', 'manager', 'cashier'],
  'screenings.edit': ['admin', 'manager'],
  'movies': ['admin', 'manager'],
  'reports': ['admin', 'manager'],
  'discounts': ['admin', 'manager'],
  'reviews': ['admin', 'manager'],
  'staff': ['admin'],
  'audit': ['admin'],
};

function can(role, permission) {
  return Boolean(PERMISSIONS[permission]?.includes(role));
}

module.exports = { ROLES, PERMISSIONS, can };
