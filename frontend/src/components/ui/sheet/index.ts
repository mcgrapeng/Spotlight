import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

export { default as Sheet } from "./Sheet.vue"
export { default as SheetClose } from "./SheetClose.vue"
export { default as SheetContent } from "./SheetContent.vue"
export { default as SheetDescription } from "./SheetDescription.vue"
export { default as SheetFooter } from "./SheetFooter.vue"
export { default as SheetHeader } from "./SheetHeader.vue"
export { default as SheetTitle } from "./SheetTitle.vue"
export { default as SheetTrigger } from "./SheetTrigger.vue"

export const sheetVariants = cva(
  // ponytail: 打开 500ms / 关闭 300ms 太慢 —— ⌘J 唤起的 AI 面板要半秒才
  // 到位。同类的侧滑面板在 200ms 左右。改成 200 / 150：进场比退场慢，
  // 退场是「撤掉」，不该比进场还拖。
  //
  // 裸 `transition` 是 `transition-all` 的同义词（Tailwind 帮你列了 11 个
  // 属性，含 box-shadow / filter / backdrop-filter）—— 只过渡真正会变的。
  //
  // 动画类**不在 base 里**，而在调用方（SheetContent）按 `inline` / `instant`
  // 决定给不给。原先它们在 base、停靠变体靠 `animate-none` 取消，但两者同优先级，
  // 而产物里 `.data-[state=open]:animate-in` 排在
  // `.data-[state=open]:animate-none` **之后**（实测 46027 vs 45130），于是后者
  // 永远输 —— 停靠面板注释里写着「不要滑入动画」，实际一直在滑。
  //
  // `inline` 变体本身已删：它现在两个分支都是空串，而「给不给动画」由
  // SheetContent 的 `animate` 算出来（停靠 / 键盘唤起都不给）。留一个空变体
  // 只会让下一个人以为改它有用。
  "fixed z-50 gap-4 bg-background p-6 shadow-lg transition-[transform,opacity] ease-app",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
            "inset-x-0 bottom-0 border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        left: "inset-y-0 left-0 h-full w-3/4 border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-sm",
        right:
            "inset-y-0 right-0 h-full w-3/4 border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
)

export type SheetVariants = VariantProps<typeof sheetVariants>
