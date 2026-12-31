const crypto = require('node:crypto');

/**
 * Generate a unique 5-digit numeric room code (10000..99999).
 */
function generateRoomCode(existingRooms) {
  for (let i = 0; i < 100; i++) {
    const code = String(crypto.randomInt(10000, 100000));
    if (!existingRooms.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

/**
 * Sanitize player display name.
 */
function sanitizeName(name) {
  return String(name || 'Người chơi').trim().slice(0, 18) || 'Người chơi';
}

module.exports = {
  generateRoomCode,
  sanitizeName,
};
