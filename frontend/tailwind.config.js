/** @type {import('tailwindcss').Config} */
const token = (name) => `hsl(var(--${name}) / <alpha-value>)`;

module.exports = {
    darkMode: ["class"],
    content: [
        "./src/**/*.{js,jsx,ts,tsx}",
        "./public/index.html"
    ],
    theme: {
        extend: {
            fontFamily: {
                sans: ['var(--font-sans)'],
                display: ['var(--font-display)'],
                mono: ['var(--font-mono)'],
            },
            borderRadius: {
                lg: 'var(--radius)',
                md: 'calc(var(--radius) - 2px)',
                sm: 'calc(var(--radius) - 4px)'
            },
            colors: {
                background: token('background'),
                foreground: token('foreground'),
                card: { DEFAULT: token('card'), foreground: token('card-foreground') },
                popover: { DEFAULT: token('popover'), foreground: token('popover-foreground') },
                primary: { DEFAULT: token('primary'), foreground: token('primary-foreground') },
                secondary: { DEFAULT: token('secondary'), foreground: token('secondary-foreground') },
                muted: { DEFAULT: token('muted'), foreground: token('muted-foreground') },
                accent: { DEFAULT: token('accent'), foreground: token('accent-foreground') },
                destructive: { DEFAULT: token('destructive'), foreground: token('destructive-foreground') },
                success: token('success'),
                warning: token('warning'),
                border: token('border'),
                input: token('input'),
                ring: token('ring'),
                navy: { DEFAULT: token('navy'), raised: token('navy-raised') },
                gold: token('gold'),
                train: token('train'),
                ferry: token('ferry'),
                event: token('event'),
                leisure: token('leisure'),
            },
            keyframes: {
                'accordion-down': {
                    from: { height: '0' },
                    to: { height: 'var(--radix-accordion-content-height)' }
                },
                'accordion-up': {
                    from: { height: 'var(--radix-accordion-content-height)' },
                    to: { height: '0' }
                },
                'fade-in': {
                    from: { opacity: '0', transform: 'translateY(8px)' },
                    to: { opacity: '1', transform: 'translateY(0)' }
                }
            },
            animation: {
                'accordion-down': 'accordion-down 0.2s ease-out',
                'accordion-up': 'accordion-up 0.2s ease-out',
                'fade-in': 'fade-in 0.25s ease-out'
            }
        }
    },
    plugins: [require("tailwindcss-animate")],
};
