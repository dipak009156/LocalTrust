import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import {
  setStep, setPhone as setFlowPhone, validatePhone as validatePhoneAction,
  setLoading, setPhoneError, goToOtp,
  handleOtpInput as handleOtpInputAction,
  setOtpError, setOtpShake, setDevOtp, tickResend, resetResend,
  setProfile, setRadius, setLocation, toggleSkill,
  startTest, selectAnswer, nextQuestion,
  setKyc,
} from './flowSlice';
import { loginSuccess, setPhone as setAuthPhone, setName as setAuthName } from './authSlice';
import { SKILLS_LIST } from '../data/constants';
import api from '../utils/api';
import { setToken } from '../firebase/auth';

// ── Demo accounts (server must also have DEMO_AUTH_ENABLED=true) ──────────────
export const DEMO_PHONES = {
  USER: '9000000001',
  WORKER: '9000000002',
  ADMIN: '9000000003',
};
export const DEMO_PHONE = DEMO_PHONES.USER;
export const DEMO_OTP = '123456';

export function useFlow() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const flow     = useSelector(s => s.flow);
  const auth     = useSelector(s => s.auth);

  // ── Resend countdown ────────────────────────────────────────────────────────
  useEffect(() => {
    if (flow.step !== 'otp' || flow.resendTimer <= 0) return;
    const id = setInterval(() => dispatch(tickResend()), 1000);
    return () => clearInterval(id);
  }, [flow.step, flow.resendTimer, dispatch]);

  // ── Send OTP ────────────────────────────────────────────────────────────────
  const sendOTP = async () => {
    const digits = flow.phone.replace(/\D/g, '');
    if (digits.length !== 10) {
      dispatch(setPhoneError('Enter a valid 10-digit number'));
      return;
    }
    dispatch(setLoading(true));

    try {
      const { data } = await api.post('/auth/send-otp', {
        phone: digits,
        role: auth.role,
      });
      if (data?.otp) {
        dispatch(setDevOtp({
          otp: data.otp,
          smsFallback: Boolean(data.smsFallback),
          fallbackReason: data.fallbackReason || '',
        }));
      } else {
        dispatch(setDevOtp({ otp: '', smsFallback: false, fallbackReason: '' }));
      }
      dispatch(goToOtp());
    } catch (err) {
      const msg = err.response?.data?.message || (err.message === 'Network Error' ? `Cannot reach server at ${api.defaults.baseURL}` : 'Failed to send OTP. Try again.');
      dispatch(setPhoneError(msg));
    } finally {
      dispatch(setLoading(false));
    }
  };

  // ── Verify OTP (supports real OTP, demo 123456, and dev bypass 456789) ──────
  const verifyOTP = async () => {
    const otp = flow.otpDigits.join('');
    if (otp.length !== 6) return;
    dispatch(setLoading(true));

    try {
      const digits   = flow.phone.replace(/\D/g, '');
      const endpoint = auth.role === 'ADMIN' ? '/auth/admin-login' : '/auth/verify-otp';

      // 1. Validate OTP or Dev Bypass Key on backend → get JWT + account
      const { data } = await api.post(endpoint, {
        phone: digits,
        otp,
        ...(auth.role !== 'ADMIN' && { role: auth.role }),
      });

      // 2. Store JWT in localStorage
      setToken(data.token);

      // 3. Save to Redux
      const account = data.account ?? {};
      dispatch(loginSuccess({ phone: flow.phone, uid: account.id, ...account }));
      dispatch(setAuthPhone(flow.phone));
      if (account.name) dispatch(setAuthName(account.name));

      // 4. Navigate based on role
      if (auth.role === 'USER') {
        navigate('/customer/home');
      } else if (auth.role === 'WORKER') {
        if (account.status === 'verified') {
          navigate('/worker/dashboard');
        } else if (account.name && account.aadhaarFront) {
          dispatch(setStep('submitted'));
        } else if (account.name) {
          dispatch(setStep('aadhaar'));
        } else {
          dispatch(setStep('profile'));
        }
      } else if (auth.role === 'ADMIN') {
        navigate('/admin');
      }

    } catch (err) {
      console.error('OTP verification error:', err);
      const msg = err.response?.data?.message || err.message || 'Invalid OTP. Please try again.';
      dispatch(setOtpError(msg));
      dispatch(setOtpShake(true));
      setTimeout(() => dispatch(setOtpShake(false)), 600);
    } finally {
      dispatch(setLoading(false));
    }
  };

  // ── Resend ──────────────────────────────────────────────────────────────────
  const resendOTP = () => {
    dispatch(resetResend());
    sendOTP();
  };

  // ── Submit Worker Onboarding ─────────────────────────────────────────────────
  const submitWorkerOnboarding = async () => {
    dispatch(setLoading(true));
    try {
      await api.patch('/worker/profile', {
        name:          flow.profile.name,
        city:          flow.profile.city,
        serviceRadius: flow.radius,
        ...(flow.homeLat && { homeLat: flow.homeLat, homeLng: flow.homeLng }),
      });

      const answered = flow.testQuestions || [];
      const correctCount = answered.filter(q => q.selected === q.answer).length;
      const testScore = answered.length > 0 ? Math.round((correctCount / answered.length) * 100) : null;

      const { data: categories } = await api.get('/booking/categories');
      const skillPayload = flow.selectedSkills.map(skillId => {
        const skillMeta = SKILLS_LIST.find(s => s.id === skillId);
        const cat = categories.find(c =>
          c.name.toLowerCase() === skillMeta?.label.toLowerCase()
        );
        return cat ? { categoryId: cat.id, badge: 'skill_tested', testScore } : null;
      }).filter(Boolean);

      if (skillPayload.length > 0) {
        await api.post('/worker/skills', { skills: skillPayload });
      }

      dispatch(setStep('submitted'));
    } catch (err) {
      console.error('Onboarding submission error:', err);
      dispatch(setOtpError('Submission failed. Please try again.'));
    } finally {
      dispatch(setLoading(false));
    }
  };

  return {
    ...flow,
    role: auth.role,

    setPhone:      (v)   => dispatch(setFlowPhone(v)),
    validatePhone: ()    => dispatch(validatePhoneAction()),
    sendOTP,

    handleOtpInput: (val, idx) => dispatch(handleOtpInputAction({ val, idx })),
    verifyOTP,
    resendOTP,

    setStep: (s) => dispatch(setStep(s)),

    setProfile:   (p)  => dispatch(setProfile(p)),
    setRadius:    (r)  => dispatch(setRadius(r)),
    setLocation:  (l)  => dispatch(setLocation(l)),
    toggleSkill:  (id) => dispatch(toggleSkill(id)),
    startTest:    ()   => dispatch(startTest()),
    selectAnswer: (i)  => dispatch(selectAnswer(i)),
    nextQuestion: ()   => dispatch(nextQuestion()),
    setKyc:       (k)  => dispatch(setKyc(k)),
    submitWorkerOnboarding,
  };
}
