import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { CustomInput, CustomButton, Logo } from '../../../components/Shared';
import { AuthLayout } from '../../../components/Auth/AuthLayout';
import { forgotPassword } from '../../../redux/features/auth/authSlice';
import {
  validateEmail,
  isEmpty,
  isError,
} from '../../../utils/utils';
import { useSnackbar } from '../../../hooks/useSnackbar';

export const ForgotPassword = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { toast } = useSnackbar();
  const [formData, setFormData] = useState({ email: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    setErrors((prev) => ({
      ...prev,
      [name]: '',
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    let newErrors = {};

    if (!formData?.email?.trim()) {
      newErrors.email = 'Email is required';
    } else if (!validateEmail(formData?.email?.trim()?.toLowerCase())) {
      newErrors.email = 'Enter a valid email address';
    }

    if (isError(newErrors)) {
      setErrors(newErrors);
      return;
    }

    const forgotPasswordPayload = {
      email: formData?.email?.trim()?.toLowerCase(),
    };

    try {
      setLoading(true);
      const result = await dispatch(forgotPassword(forgotPasswordPayload));

      if (result?.meta?.requestStatus === 'fulfilled') {
        // Backend returns the same response whether or not the email exists
        // (enumeration-safe). Message intentionally generic.
        toast.success("If an account exists for that email, we've sent password reset instructions.");
        setLoading(false);
        setFormData({ email: '' });
        navigate('/login');
      } else {
        setLoading(false);
        toast.error("Couldn't send reset email right now. Please try again in a minute.");
      }
    } catch (err) {
      console.log(err);
      setLoading(false);
      toast.error("Couldn't send reset email right now. Please try again in a minute.");
    }
  };

  return (
    <AuthLayout title="Forgot Password">
      <div className="mx-auto w-full max-w-sm lg:w-96">
        <span className='aurora-eyebrow block mb-2'>RESET PASSWORD</span>
        <h2 className="aurora-display text-3xl tracking-tight" style={{ color: 'var(--aurora-text)', letterSpacing: '-0.6px' }}>
          Forgot your password?
        </h2>
        <p className="mt-2 text-sm" style={{ color: 'var(--aurora-sub)' }}>
          Enter your email address and we'll send you a password reset link
        </p>

        <div className="mt-8">
          <form onSubmit={handleSubmit} className="">
            <div className="space-y-8">
              <CustomInput
                label="Email"
                name="email"
                type="text"
                value={formData.email}
                onChange={handleChange}
                placeholder="Enter your email"
                error={!!errors.email}
                errorMsg={errors.email}
                autoFocus
              />
            </div>

            <div className="flex flex-col gap-3 mt-8">
              <CustomButton
                disabled={isEmpty(formData)}
                type="submit"
                loading={loading}
                sx={{
                  width: '100%',
                  height: '48px',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg, #B4DDA4, #C8F6B6)',
                  color: 'var(--dst-on-fill-ink)',
                  fontWeight: 700,
                  boxShadow: '0 8px 22px rgba(180,221,164,0.30)',
                  '&:hover': {
                    background: 'linear-gradient(135deg, #9CCB8C, #6A4D14)',
                    boxShadow: '0 10px 26px rgba(180,221,164,0.40)',
                  },
                  '&:disabled': {
                    background: 'linear-gradient(135deg, #B4DDA4, #C8F6B6)',
                    color: 'var(--dst-on-fill-ink)',
                    opacity: 0.5,
                  },
                }}
              >
                Send Reset Link
              </CustomButton>

              <p className="text-sm text-center" style={{ color: 'var(--aurora-sub)' }}>
                Remember your password?{' '}
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="cursor-pointer font-semibold hover:underline"
                  style={{ color: 'var(--aurora-accent-deep)' }}
                >
                  Back to Login
                </button>
              </p>
            </div>
          </form>
        </div>
      </div>
    </AuthLayout>
  );
}
