const jwt = require('jsonwebtoken');

const DEV_FALLBACK_SECRET = 'lt_dev_jwt_secret_key_32_characters_min';

/**
 * Returns the JWT signing/verification secret.
 * Production requires an explicit JWT_SECRET; non-production falls back safely.
 */
function getJwtSecret() {
    if (process.env.JWT_SECRET && process.env.JWT_SECRET !== 'replace-with-a-random-secret-of-at-least-32-characters') {
        return process.env.JWT_SECRET;
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET must be configured in production');
    }
    return DEV_FALLBACK_SECRET;
}

function signToken(payload, expiresIn = '30d') {
    return jwt.sign(payload, getJwtSecret(), { expiresIn });
}

function verifyToken(token) {
    return jwt.verify(token, getJwtSecret());
}

module.exports = {
    getJwtSecret,
    signToken,
    verifyToken,
};
