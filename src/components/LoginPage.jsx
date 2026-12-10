import React from 'react';
import { AuthPage } from './AuthPage';

/**
 * Dedicated standalone Login Page (/login)
 */
export function LoginPage({ onAuthSuccess, onNavigateHome, onSwitchToSignup }) {
  return (
    <AuthPage
      initialMode="login"
      separatePage
      onAuthSuccess={onAuthSuccess}
      onNavigateHome={onNavigateHome}
      onSwitchPage={(targetPath) => {
        if (targetPath === '/signup' && onSwitchToSignup) {
          onSwitchToSignup();
        }
      }}
    />
  );
}

export default LoginPage;
