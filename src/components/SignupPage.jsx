import React from 'react';
import { AuthPage } from './AuthPage';

/**
 * Dedicated standalone Sign Up Page (/signup)
 */
export function SignupPage({ onAuthSuccess, onNavigateHome, onSwitchToLogin }) {
  return (
    <AuthPage
      initialMode="register"
      separatePage
      onAuthSuccess={onAuthSuccess}
      onNavigateHome={onNavigateHome}
      onSwitchPage={(targetPath) => {
        if (targetPath === '/login' && onSwitchToLogin) {
          onSwitchToLogin();
        }
      }}
    />
  );
}

export default SignupPage;
