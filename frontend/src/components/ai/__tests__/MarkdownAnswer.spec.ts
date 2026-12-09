import { describe, expect, it } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import MarkdownAnswer from '../MarkdownAnswer.vue'

function render(text: string, pods?: string[]) {
  return mount(MarkdownAnswer, {
    props: { text, ...(pods ? { pods } : {}) },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

describe('MarkdownAnswer', () => {
  it('renders a heading as a heading', () => {
    const w = render('## 为什么这个 Pod 在重启')
    expect(w.find('h3').exists()).toBe(true)
    expect(w.find('h3').text()).toBe('为什么这个 Pod 在重启')
  })

  it('renders a bullet list as a list', () => {
    const w = render('- 第一条\n- 第二条')
    expect(w.findAll('li').length).toBe(2)
    expect(w.find('ul').exists()).toBe(true)
  })

  it('renders strong and emphasis as elements', () => {
    const w = render('这是**重点**，那是*次要*')
    expect(w.find('strong').text()).toBe('重点')
    expect(w.find('em').text()).toBe('次要')
  })

  it('renders a fenced code block as <pre><code>', () => {
    const w = render('\`\`\`bash\nkubectl get pods\n\`\`\`')
    expect(w.find('pre code').text()).toBe('kubectl get pods')
  })

  it('does not turn markup into elements — the text stays text', () => {
    // The whole point of rendering a tree instead of an HTML string.
    const w = render('<img src=x onerror="alert(1)">')
    expect(w.find('img').exists()).toBe(false)
    expect(w.text()).toContain('<img src=x')
  })

  it('does not make a javascript: link clickable', () => {
    const w = render('[点我](javascript:alert(1))')
    expect(w.find('a').exists()).toBe(false)
  })

  it('makes an http link safe to click', () => {
    const w = render('[文档](https://example.com/a)')
    const a = w.find('a')
    expect(a.exists()).toBe(true)
    expect(a.attributes('href')).toBe('https://example.com/a')
    expect(a.attributes('rel')).toBe('noopener noreferrer')
  })
})

// ── Pod 名链接化 ──────────────────────────────────────────────────────
//
// 模型说「default/nginx 重启了 21,320 次」时，读者要验证得自己复制粘贴。
// 但**不能拿正则猜**哪个词是 Pod 名 —— 猜错就是一个指向不存在 Pod 的假
// 链接。所以只有调用方给的真实列表里的名字才会被链接。
describe('MarkdownAnswer — Pod 名链接化', () => {
  it('links a pod name that is in the provided list', () => {
    const w = render('`default/nginx` 重启了 21,320 次', ['default/nginx'])
    const link = w.findComponent(RouterLinkStub)
    expect(link.exists()).toBe(true)
    expect(link.props('to')).toEqual({ name: 'pod-detail', params: { namespace: 'default', name: 'nginx' } })
    expect(link.text()).toBe('default/nginx')
  })

  it('links a bare pod name when it is unambiguous', () => {
    const w = render('nginx 在重启', ['default/nginx'])
    expect(w.findComponent(RouterLinkStub).exists()).toBe(true)
  })

  it('does NOT link a name that is not in the list', () => {
    // 模型编了一个名字，或者读者在别处看到的 —— 不能给假链接。
    const w = render('`kube-system/coredns` 也有问题', ['default/nginx'])
    expect(w.findComponent(RouterLinkStub).exists()).toBe(false)
    expect(w.text()).toContain('kube-system/coredns')
  })

  it('does NOT link a bare name that is ambiguous across namespaces', () => {
    // 两个 namespace 里都有 nginx：裸名不知道该去哪，宁可不链接。
    const w = render('nginx 在重启', ['default/nginx', 'prod/nginx'])
    expect(w.findComponent(RouterLinkStub).exists()).toBe(false)
  })

  it('still links the fully-qualified form of an ambiguous name', () => {
    const w = render('`prod/nginx` 在重启', ['default/nginx', 'prod/nginx'])
    const link = w.findComponent(RouterLinkStub)
    expect(link.exists()).toBe(true)
    expect(link.props('to')).toEqual({ name: 'pod-detail', params: { namespace: 'prod', name: 'nginx' } })
  })

  it('prefers the longest match so ns/name is not split', () => {
    const w = render('`default/nginx` 在重启', ['default/nginx', 'nginx'])
    const links = w.findAllComponents(RouterLinkStub)
    expect(links.length).toBe(1)
    expect(links[0]!.text()).toBe('default/nginx')
  })

  it('links nothing when no pod list is given', () => {
    const w = render('`default/nginx` 在重启')
    expect(w.findComponent(RouterLinkStub).exists()).toBe(false)
  })

  it('keeps injection impossible while linking', () => {
    // 链接化是在 VNode 层做的，不经过 HTML 字符串。
    const w = render('<img src=x onerror="alert(1)"> default/nginx', ['default/nginx'])
    expect(w.find('img').exists()).toBe(false)
  })
})
