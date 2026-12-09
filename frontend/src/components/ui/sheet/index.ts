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
  // `inline`（停靠）不要滑入动画。停靠时面板是把日志舞台**推开** 360px
  // （`PodDetailView` 的 `transition-[padding]`），那块位移本身就是它的出场
  // 方式；再叠一个滑入就是同一个动作发生两次，而且是两个不同的曲线 —
  // padding 走 --ease（200ms），slide 走 tailwindcss-animate 的默认时长。
  // 读者看到的是日志先被推走、面板再从右边滑进来叠上去。
  //
  // 关闭同理：padding 收回 200ms，而 slide-out 只给 150ms，两者不同步。
  "fixed z-50 gap-4 bg-background p-6 shadow-lg transition ease-app data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-150 data-[state=open]:duration-200",
  {
    variants: {
      /**
       * 停靠在内容旁边而不是盖在上面：没有遮罩，也没有滑入动画
       * （见上面）。此时它的出场方式由调用方决定 —— 推开而不是滑入。
       *
       * `animate-none` 是够的：slide-in-from-right 是**动画**（由 keyframe
       * 驱动 transform），animation-name 一没，transform 就不成立。不需要
       * 再把 slide 类清成 `-from-right-0` —— 那个类 tailwindcss-animate
       * 根本不生成（`0` 不是合法距离），写了也是死类。
       */
      inline: {
        true: "data-[state=open]:animate-none data-[state=closed]:animate-none",
        false: "",
      },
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
      inline: false,
    },
  },
)

export type SheetVariants = VariantProps<typeof sheetVariants>
