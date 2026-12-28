import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'gold' | 'secondary' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ 
  children, 
  variant = 'primary', 
  size = 'md',
  isLoading, 
  className = '', 
  ...props 
}) => {
  const baseStyles = "rounded-lg font-bold transition-all duration-300 transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2";
  
  const sizes = {
    sm: "px-3 py-1.5 text-sm",
    md: "px-6 py-3",
    lg: "px-8 py-4 text-lg"
  };
  
  const variants = {
    // Red (Shark) - Primary Action
    primary: "bg-acionar text-white shadow-lg shadow-red-900/20 hover:bg-sinal-red-600 border border-transparent",
    
    // Gold - Premium/Status
    gold: "bg-gradient-to-r from-acento to-acento-b5942f text-base-sobre-destaque shadow-lg shadow-acento/20 hover:shadow-acento/40 border border-acento",
    
    // Secondary - Dark Grey
    secondary: "bg-z-apoio text-tinta hover:bg-z-trilho border border-z-borda",
    
    // Danger - Also Red, but keeping for semantic clarity if needed differently later
    danger: "bg-sinal-red-600 text-white hover:bg-sinal-red-700 shadow-lg shadow-red-600/20",
    
    // Outline - Gold Text
    outline: "bg-transparent text-acento-ouro border border-acento-ouro hover:bg-acento-ouro/10"
  };

  return (
    <button 
      className={`${baseStyles} ${sizes[size]} ${variants[variant]} ${className}`}
      disabled={isLoading || props.disabled}
      {...props}
    >
      {isLoading ? (
        <svg className={`animate-spin text-current ${size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
      ) : children}
    </button>
  );
};