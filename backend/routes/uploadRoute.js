const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cloudinary = require('../lib/cloudinary');
const { requireAuth } = require('../middleware/auth');
const { Readable } = require('stream');
const logger = require('../utils/logger');

const UPLOADS_ROOT = path.join(__dirname, '..', 'uploads');

// Store file in memory — pipe to Cloudinary or local mock storage fallback
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image and video files are allowed'), false);
        }
    },
});

const isCloudinaryConfigured = () =>
    Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_CLOUD_NAME !== 'replace-me' &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_KEY !== 'replace-me' &&
        process.env.CLOUDINARY_API_SECRET &&
        process.env.CLOUDINARY_API_SECRET !== 'replace-me'
    );

async function saveLocalMockUpload(file, folder, req) {
    const safeFolder = String(folder || 'uploads').replace(/[^a-zA-Z0-9_-]/g, '');
    const targetDir = path.join(UPLOADS_ROOT, safeFolder);
    await fs.promises.mkdir(targetDir, { recursive: true });

    const extFromMime = file.mimetype?.split('/')[1]?.replace(/[^a-zA-Z0-9]/g, '') || 'bin';
    const ext = path.extname(file.originalname || '').replace(/[^.a-zA-Z0-9]/g, '') || `.${extFromMime}`;
    const filename = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    const fullPath = path.join(targetDir, filename);

    await fs.promises.writeFile(fullPath, file.buffer);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const publicId = `local/${safeFolder}/${filename}`;
    return {
        url: `${baseUrl}/uploads/${safeFolder}/${filename}`,
        publicId,
        mocked: true,
    };
}

/**
 * POST /api/upload
 * Authenticated — any role can upload.
 * Body: multipart/form-data with field "file" and optional "folder" text field.
 * Returns: { url, publicId, mocked? }
 */
router.post('/', requireAuth, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (err) {
            return res.status(400).json({ message: err.message || 'Invalid file upload' });
        }
        next();
    });
}, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'No file received' });
        }

        const folder = req.body.folder || 'uploads';

        if (!isCloudinaryConfigured()) {
            if (process.env.NODE_ENV !== 'production') {
                const mockResult = await saveLocalMockUpload(req.file, folder, req);
                logger.info(`[UPLOAD FALLBACK] Cloudinary not configured; stored locally -> ${mockResult.url}`);
                return res.status(200).json(mockResult);
            }
            return res.status(500).json({ message: 'Cloud storage is not configured' });
        }

        try {
            const uploadResult = await new Promise((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream(
                    {
                        folder: `localtrust/${folder}`,
                        resource_type: 'auto',
                        use_filename: false,
                        unique_filename: true,
                    },
                    (error, result) => {
                        if (result) resolve(result);
                        else reject(error);
                    }
                );

                const readable = new Readable();
                readable._read = () => {};
                readable.push(req.file.buffer);
                readable.push(null);
                readable.pipe(stream);
            });

            logger.info(`Upload OK — ${uploadResult.secure_url}`);
            return res.status(200).json({
                url: uploadResult.secure_url,
                publicId: uploadResult.public_id,
            });
        } catch (cloudErr) {
            // In non-production, gracefully fall back to local storage if Cloudinary fails or hits quota
            if (process.env.NODE_ENV !== 'production') {
                logger.warn(`[UPLOAD MOCK FALLBACK] Cloudinary failed (${cloudErr.message}); saving locally.`);
                const mockResult = await saveLocalMockUpload(req.file, folder, req);
                return res.status(200).json(mockResult);
            }
            throw cloudErr;
        }
    } catch (err) {
        logger.error('Upload error:', err);
        return res.status(500).json({ message: 'Upload failed', error: err.message });
    }
});

module.exports = router;
