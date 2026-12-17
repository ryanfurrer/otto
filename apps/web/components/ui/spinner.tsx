import { cn } from "cn"
import { Icon } from "@/components/ui/icon"
import { Loading03Icon } from "@hugeicons/core-free-icons"

function Spinner({ className, strokeWidth = 2, ...props }: React.ComponentProps<"svg">) {
  return (
    <Icon
      icon={Loading03Icon}
      strokeWidth={Number(strokeWidth)}
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
