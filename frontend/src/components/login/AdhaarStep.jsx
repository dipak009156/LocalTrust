import { useState } from 'react';
import { useFlow } from '../../store/useFlow';
import { uploadFile } from '../../firebase/uploadFile';
import api from '../../utils/api';

function UploadRow({ id, icon, label, sub, capture, field, isDone, isUploading, currentProgress, onFile }) {
  return (
    <label htmlFor={id}
      className={`flex items-center justify-between p-4 border-2 border-dashed rounded-2xl cursor-pointer transition-all
        ${isDone ? 'border-green-400 bg-green-50' : 'border-slate-300 bg-slate-50 hover:border-blue-400'}`}
    >
      <div className="flex items-center gap-3">
        <span className="text-2xl">{icon}</span>
        <div>
          <p className="text-sm font-bold text-slate-700">{label}</p>
          <p className="text-xs text-slate-400">
            {isUploading && currentProgress > 0 && currentProgress < 100
              ? `Uploading ${currentProgress}%`
              : sub}
          </p>
        </div>
      </div>
      <span className={`text-sm font-bold ${isDone ? 'text-green-600' : 'text-blue-600'}`}>
        {isUploading && currentProgress > 0 && currentProgress < 100
          ? <span className="text-blue-600">{currentProgress}%</span>
          : isDone ? '✅' : capture ? 'Camera' : 'Upload'}
      </span>
      <input
        type="file" id={id} accept="image/*"
        capture={capture || undefined}
        className="hidden"
        onChange={(e) => onFile(field, e.target.files?.[0])}
      />
    </label>
  );
}

/**
 * AadhaarStep
 * - Worker uploads Aadhaar front, back, and a live selfie
 * - Files are uploaded via backend to Cloudinary
 * - URLs are sent to POST /api/worker/kyc
 * - On success → calls submitWorkerOnboarding (saves profile + skills) → step = 'submitted'
 */
export default function AadhaarStep() {
  const { kyc, setKyc, setStep, loading, submitWorkerOnboarding } = useFlow();

  // Store actual File objects separately from kyc boolean flags
  const [files, setFiles] = useState({ front: null, back: null, selfie: null });
  const [progress, setProgress] = useState({ front: 0, back: 0, selfie: 0 });
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const valid = kyc.front && kyc.back && kyc.selfie;

  const handleFile = (field, file) => {
    if (!file) return;
    setFiles(prev => ({ ...prev, [field]: file }));
    setKyc({ ...kyc, [field]: true });
  };

  const handleSubmit = async () => {
    if (!valid || uploading) return;
    setError('');
    setUploading(true);

    try {
      const workerUid = Date.now();

      const [frontUrl, backUrl, selfieUrl] = await Promise.all([
        uploadFile(files.front,  `kyc/worker_${workerUid}_front`,  (p) => setProgress(prev => ({ ...prev, front: p }))),
        uploadFile(files.back,   `kyc/worker_${workerUid}_back`,   (p) => setProgress(prev => ({ ...prev, back: p }))),
        uploadFile(files.selfie, `kyc/worker_${workerUid}_selfie`, (p) => setProgress(prev => ({ ...prev, selfie: p }))),
      ]);

      await api.post('/worker/kyc', {
        aadhaarFront:  frontUrl,
        aadhaarBack:   backUrl,
        aadhaarSelfie: selfieUrl,
      });

      await submitWorkerOnboarding();

    } catch (err) {
      console.error('KYC upload error:', err);
      setError('Upload failed. Please check your connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <button onClick={() => setStep('test')} className="text-slate-400 hover:text-slate-700 transition-colors">←</button>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 mb-0.5">Identity Verification</h2>
          <p className="text-slate-500 text-sm">Required to become a verified partner</p>
        </div>
      </div>

      <div className="space-y-3">
        <UploadRow
          id="aadhaar-front"
          icon="🪪"
          label="Aadhaar Front"
          sub="Clear photo of front side"
          field="front"
          isDone={kyc.front}
          isUploading={uploading}
          currentProgress={progress.front}
          onFile={handleFile}
        />
        <UploadRow
          id="aadhaar-back"
          icon="🪪"
          label="Aadhaar Back"
          sub="Clear photo of back side"
          field="back"
          isDone={kyc.back}
          isUploading={uploading}
          currentProgress={progress.back}
          onFile={handleFile}
        />
        <UploadRow
          id="aadhaar-selfie"
          icon="🤳"
          label="Live Selfie"
          sub="Must match your Aadhaar photo"
          capture="user"
          field="selfie"
          isDone={kyc.selfie}
          isUploading={uploading}
          currentProgress={progress.selfie}
          onFile={handleFile}
        />
      </div>

      {error && <p className="text-red-500 text-xs font-semibold text-center">{error}</p>}

      <button
        onClick={handleSubmit}
        disabled={!valid || uploading || loading}
        className={`w-full py-4 rounded-2xl font-bold text-base transition-all active:scale-[0.98] flex items-center justify-center gap-2
          ${valid && !uploading && !loading
            ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-100'
            : 'bg-slate-100 text-slate-400 cursor-not-allowed'}`}
      >
        {(uploading || loading) ? (
          <>
            <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
            {uploading ? 'Uploading photos...' : 'Submitting...'}
          </>
        ) : 'Submit Application'}
      </button>
    </div>
  );
}
