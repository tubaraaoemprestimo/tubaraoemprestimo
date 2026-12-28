import { coresDoTailwind, variaveisDoTema } from './tema/cores.js';

/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./components/**/*.{js,ts,jsx,tsx}",
        "./pages/**/*.{js,ts,jsx,tsx}",
        "./src/**/*.{js,ts,jsx,tsx}",
        "./App.tsx",
        "./index.tsx"
    ],
    darkMode: 'class',
    theme: {
        extend: {
            colors: {
                gold: 'var(--color-secondary)',
                shark: 'var(--color-primary)',
                background: 'var(--color-background)',
            },
            ...coresDoTailwind,
            fontFamily: {
                sans: ['Inter', 'system-ui', 'sans-serif'],
            },
            animation: {
                'fade-in': 'fadeIn 0.3s ease-out',
                'slide-up': 'slideUp 0.3s ease-out',
                'pulse-slow': 'pulse 3s infinite',
            },
            typography: {
                DEFAULT: {
                    css: {
                        maxWidth: 'none',
                        color: 'rgb(var(--t-letra-z-secundario))',
                        a: {
                            color: 'rgb(var(--t-letra-acento-ouro))',
                            '&:hover': {
                                color: '#B8860B',
                            },
                        },
                        strong: {
                            color: 'rgb(var(--t-letra-tinta))',
                        },
                        h1: {
                            color: 'rgb(var(--t-letra-tinta))',
                        },
                        h2: {
                            color: 'rgb(var(--t-letra-tinta))',
                        },
                        h3: {
                            color: 'rgb(var(--t-letra-tinta))',
                        },
                        h4: {
                            color: 'rgb(var(--t-letra-tinta))',
                        },
                        code: {
                            color: 'rgb(var(--t-letra-acento-ouro))',
                        },
                        'ul > li::marker': {
                            color: 'rgb(var(--t-letra-acento-ouro))',
                        },
                        'ol > li::marker': {
                            color: 'rgb(var(--t-letra-acento-ouro))',
                        },
                    },
                },
            },
        },
    },
    plugins: [
        require('@tailwindcss/typography'),
        ({ addBase }) => addBase(variaveisDoTema),
    ],
}
