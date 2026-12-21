import { Toaster as Sonner, toast } from "sonner"

const Toaster = (props) => (
  <Sonner
    theme="light"
    position="top-center"
    richColors
    closeButton
    toastOptions={{ style: { fontFamily: 'var(--font-sans)', borderRadius: '12px' } }}
    {...props} />
)

export { Toaster, toast }
