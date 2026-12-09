<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Menu } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { cn } from '@/lib/utils'
import LogoMark from '@/components/common/LogoMark.vue'
import ClusterCombobox from '@/components/common/ClusterCombobox.vue'
import NamespaceCombobox from '@/components/common/NamespaceCombobox.vue'
import OfflineBanner from '@/components/common/OfflineBanner.vue'

const { t } = useI18n()
const route = useRoute()

/**
 * Pod 详情页的命名空间由地址决定，改顶栏这个全局选择器这页不会变 ——
 * 一个看着能用、点了没反应的控件。锁住并说清原因。
 */
const namespaceLocked = computed(() => route.name === 'pod-detail')

defineEmits<{
  'open-mobile-menu': []
}>()

const headerEl = ref<HTMLElement | null>(null)
let observer: ResizeObserver | null = null

/**
 * 把顶栏的真实高度写进 --app-header-h。
 *
 * Pod 详情页用它算自己该有多高（100dvh 减去外壳），好让日志区拿到
 * 剩余的全部空间。之前这里写死 2.75rem —— 那是单行顶栏的高度。移动端
 * 顶栏是两行 grid（菜单/logo 一行，集群+命名空间一行），实测约 110px，
 * 于是页面比视口高出 67px，日志面板自己那行状态条（实时 / 自动跟随 /
 * 本地时间）被推出屏幕外，而整页还多出一段滚动。
 *
 * 写死一个更大的数也能糊过去，但那是把一个已知错误换成另一个。顶栏
 * 高度取决于内容（两个 combobox 会不会换行、语言切换器的宽度），实测
 * 才是真的。ResizeObserver 在高度变化时重新写一次。
 */
onMounted(() => {
  const el = headerEl.value
  if (!el) return
  const write = () => {
    const h = el.offsetHeight
    if (h > 0) document.documentElement.style.setProperty('--app-header-h', `${h}px`)
  }
  write()
  // 特性检测：没有 ResizeObserver 的环境里 `new` 是 ReferenceError，而它跑在
  // onMounted 里 —— 那一抛会进 App.vue 的 onErrorCaptured，顶栏所在的整棵
  // 内容区被换成错误页。没有它只是不会跟着顶栏高度重算（移动端两行 grid
  // 变高时 Pod 详情页会高出几十像素），而那个兜底值本身还在 CSS 里。
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(write)
    observer.observe(el)
  }
})

onUnmounted(() => {
  observer?.disconnect()
  observer = null
})
</script>

<template>
  <div
    ref="headerEl"
    class="sticky top-0 z-40 border-b bg-background"
  >
    <!--
      离线提示条放在 sticky 根节点**里面**。
      放在 <header> 里（AppHeader 的父元素）时它不 sticky：实测页面滚 29px
      它就跑到视口上方（top: -29px）—— 而断网时读者可能正在页面中间滚动，
      他需要的正是「屏幕上这屏有多旧」。
      放进 sticky 根节点后，ResizeObserver 量到的顶栏高度也会把它算进去，
      Pod 详情页的 100dvh 减法不用改。
    -->
    <OfflineBanner />
    <!--
      ponytail: 移动端顶栏重排。
      原来是一行 flex：hamburger + logo + 集群(180px) + namespace(160px) + 语言切换器。
      390px 视口下这三个控件加起来 464px，实测 documentElement.scrollWidth = 433，
      语言切换器直接印在 namespace 选择器上 —— 用户看不到自己正在看哪个 namespace，
      而那是这个应用最核心的上下文信息。
      现在移动端用 grid 显式定位：第 1 行 = 菜单/logo，第 2 行 = 集群+namespace。
      md 以上切回 flex，md:contents 让 combobox 回到自然文档序（logo 之后）。
      主题 + 语言是「偏好」，已经移去侧边栏底部挨着设置，顶栏只留「范围」。
    -->
    <div class="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2 px-3 py-2 md:flex md:h-12 md:gap-3 md:px-4 md:py-0">
      <!-- mobile only: hamburger 触发 drawer；desktop 下让出最左给 logo -->
      <button
        type="button"
        class="md:hidden col-start-1 row-start-1 inline-flex items-center justify-center size-9 rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background touch-target"
        :aria-label="t('nav.openMenu')"
        @click="$emit('open-mobile-menu')"
      >
        <Menu :size="20" :stroke-width="1.75" aria-hidden="true" />
      </button>

      <router-link
        to="/dashboard"
        :class="cn(
          'group col-start-2 row-start-1 flex items-center gap-2 mr-1 md:mr-2 rounded-md py-1 pr-1',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          // 实测 390px 上这个链接是 318×36：字标是全站唯一写着产品名的地方，
          // 而它下面就是集群/namespace 组合框 —— 手指点偏了就跳回总览。
          // 上下外扩 4px 补到 44px 高，左右不动（左边是菜单按钮）。
          'touch-target-y',
        )"
        :aria-label="t('nav.home')"
      >
        <span class="inline-flex items-center justify-center size-7 text-foreground">
          <LogoMark :size="26" />
        </span>
        <!--
          ponytail: 只留字标，不留 tagline。

          副标题「集群驾驶舱」在 48px 的顶栏里是第二行 12px 灰字：它把顶栏
          撑成两行、占掉 ~120px 宽，而它说的事情每一页的 h1 都在说。字标本身
          留着 —— 侧栏折成轨之后，这是全站唯一写着产品名的地方。
        -->
        <span class="hidden sm:inline text-sm font-semibold tracking-tight text-foreground">Spotlight</span>
      </router-link>

      <!--
        ponytail: 集群 + 命名空间是一个范围，不是两个控件。

        它们回答的是同一个问题（「我在看哪儿」），拆成两个带自己边框的盒子
        读起来像两个不相关的下拉。并成一枚两段的控件：共享一条中缝，第一段
        右圆角收掉、第二段左圆角收掉，中间那条线由第二段的左边框提供。
      -->
      <div class="col-start-1 col-end-3 row-start-2 flex items-center md:contents">
        <!--
          `touch-target-y` 而不是 `touch-target`：两枚组合框共享中缝（间距 0），
          四边外扩会让它们的命中区重叠 20px。实测 390px 上它们是 183/184×36。
          只上下扩：36+16=52px，左右一个像素不动。
        -->
        <div class="flex items-center flex-1 min-w-0 md:flex-none">
          <ClusterCombobox class="min-w-0 flex-1 md:flex-none rounded-l-md rounded-r-none border-r-0 touch-target-y" />
          <NamespaceCombobox
            class="min-w-0 flex-1 md:flex-none rounded-r-md rounded-l-none touch-target-y"
            :disabled="namespaceLocked"
            :disabled-reason="t('namespace.lockedOnDetail')"
          />
        </div>
      </div>
    </div>
  </div>
</template>
