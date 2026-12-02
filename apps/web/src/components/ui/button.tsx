import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/*
 * Restyled to the Nuvora design system (components/Button): pills throughout.
 * label type 600 13/16; sm 32px, md 40px (default), lg 48px;
 * default = yellow action fill with ink label; buy = orange, the single strongest
 * action on a page; solid = navy; secondary = white + line-strong border;
 * ghost = ink on a primary-soft hover; danger = danger fill, on-danger text.
 * Never white text on yellow or orange.
 * Focus ring and press scale come from globals.css.
 */
const baseButtonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-[13px] leading-4 font-semibold tracking-[0.01em] whitespace-nowrap outline-none select-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-action text-on-action hover:bg-action-hover",
        buy: "bg-buy text-on-action hover:bg-buy-hover",
        solid: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline:
          "border-line-strong bg-surface-raised text-foreground hover:bg-surface-sunken aria-expanded:bg-surface-sunken",
        secondary:
          "border-line-strong bg-surface-raised text-foreground hover:bg-surface-sunken aria-expanded:bg-surface-sunken",
        ghost:
          "text-foreground hover:bg-primary-soft hover:text-primary-ink aria-expanded:bg-primary-soft aria-expanded:text-primary-ink",
        destructive: "bg-destructive text-on-danger hover:bg-destructive/90",
        link: "text-link underline-offset-4 hover:text-link-hover hover:underline",
      },
      size: {
        default:
          "h-10 gap-2 px-4 has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3",
        xs: "h-6 gap-1 px-2 text-xs has-data-[icon=inline-end]:pe-1.5 has-data-[icon=inline-start]:ps-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3 has-data-[icon=inline-end]:pe-2.5 has-data-[icon=inline-start]:ps-2.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-12 gap-2 px-6 text-[15px] leading-5 has-data-[icon=inline-end]:pe-5 has-data-[icon=inline-start]:ps-5",
        icon: "size-10",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * Merged so a variant's border, size and text classes beat the base ones even
 * when used without <Button> (e.g. on a Next.js <Link>).
 */
const buttonVariants = (
  props?: Parameters<typeof baseButtonVariants>[0]
): string => cn(baseButtonVariants(props))

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof baseButtonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
