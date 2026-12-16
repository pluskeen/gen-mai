import { describe, expect, it } from 'vitest'
import {
  atomKind,
  buildPathSteps,
  buildPathText,
  isDashedAtom,
  pathTypeLabel,
} from '../../../src/utils/kinship/pathSteps.js'

const codes = (steps) => steps.map((s) => s.code)
const labels = (steps) => steps.map((s) => s.label)

describe('buildPathSteps', () => {
  it('空码返回空数组（无法作图）', () => {
    expect(buildPathSteps({ relationCode: null })).toEqual([])
    expect(buildPathSteps({})).toEqual([])
    expect(buildPathSteps({ relationCode: '' })).toEqual([])
  })

  it('父亲：我 → 爸爸，抬一级', () => {
    const steps = buildPathSteps({ relationCode: 'f', baseName: '张三', targetName: '张父' })
    expect(codes(steps)).toEqual(['self', 'f'])
    expect(labels(steps)).toEqual(['我', '爸爸'])
    expect(steps.map((s) => s.level)).toEqual([0, 1])
    expect(steps[0].isBase).toBe(true)
    expect(steps[1].isTarget).toBe(true)
    expect(steps[1].sub).toBe('张父')
  })

  it('堂兄 f,xb,s&o：先上两代再下一级回到同辈', () => {
    const steps = buildPathSteps({ relationCode: 'f,xb,s&o' })
    // f(+1) → xb(同辈，保持 +1) → s(-1) 回 0
    expect(steps.map((s) => s.level)).toEqual([0, 1, 1, 0])
    // &o 落在码尾的 s 上，只有 xb/xs 处在码尾时才改词，故中间那段仍是「兄弟」
    expect(labels(steps)).toEqual(['我', '爸爸', '兄弟', '儿子'])
    expect(steps[3].label).toBe('儿子')
  })

  it('哥哥 xb&o：长幼标记落在码尾非配偶原子上，改词为哥哥', () => {
    const steps = buildPathSteps({ relationCode: 'xb&o' })
    expect(labels(steps)).toEqual(['我', '哥哥'])
    expect(steps[1].level).toBe(0)
  })

  it('弟弟 xb&l 与姐妹 xs&o', () => {
    expect(labels(buildPathSteps({ relationCode: 'xb&l' }))).toEqual(['我', '弟弟'])
    expect(labels(buildPathSteps({ relationCode: 'xs&o' }))).toEqual(['我', '姐姐'])
    expect(labels(buildPathSteps({ relationCode: 'xs&l' }))).toEqual(['我', '妹妹'])
  })

  it('配偶后缀不吃长幼：堂嫂 f,xb,s&o,w 里 &o 只修饰 s', () => {
    const steps = buildPathSteps({ relationCode: 'f,xb,s&o,w' })
    const spouseStep = steps[steps.length - 1]
    expect(spouseStep.code).toBe('w')
    expect(spouseStep.label).toBe('老婆')
    expect(spouseStep.kind).toBe('spouse')
    // 配偶不改变世代
    expect(spouseStep.level).toBe(steps[steps.length - 2].level)
  })

  it('外甥 d,s：先降一级再降一级', () => {
    const steps = buildPathSteps({ relationCode: 'd,s' })
    expect(steps.map((s) => s.level)).toEqual([0, -1, -2])
  })

  it('养育关系与血亲同实线：养父 adopt_f', () => {
    const steps = buildPathSteps({ relationCode: 'adopt_f' })
    expect(steps[1].dashed).toBe(false)
    expect(steps[1].level).toBe(1)
    expect(steps[1].kind).toBe('up')
  })

  it('推导路径关系段一律实线', () => {
    expect(isDashedAtom('step_w')).toBe(false)
    expect(isDashedAtom('ex_w')).toBe(false)
    expect(isDashedAtom('step_s')).toBe(false)
    expect(isDashedAtom('adopt_f')).toBe(false)
    expect(isDashedAtom('adopt_s')).toBe(false)
    expect(isDashedAtom('f')).toBe(false)
    expect(isDashedAtom('w')).toBe(false)
    expect(isDashedAtom('xb')).toBe(false)
  })

  it('同夫：标记为配偶类且不产生世代位移', () => {
    const steps = buildPathSteps({ relationCode: 'os', pathType: 'co-spouse' })
    expect(steps[1].label).toBe('同夫')
    expect(steps[1].kind).toBe('spouse')
    expect(steps[1].level).toBe(0)
  })

  it('单原子父亲的伴侣 f_partner 归到上一代', () => {
    const steps = buildPathSteps({ relationCode: 'f_partner' })
    expect(steps[1].code).toBe('f_partner')
    expect(steps[1].label).toBe('父亲的伴侣')
    expect(steps[1].level).toBe(1)
    expect(steps[1].kind).toBe('spouse')
  })

  it('每一段都带唯一 id，供图形与清单共用 key', () => {
    const steps = buildPathSteps({ relationCode: 'f,xb,s&o,w' })
    const ids = new Set(steps.map((s) => s.id))
    expect(ids.size).toBe(steps.length)
  })
})

describe('atomKind', () => {
  it('按上行 / 下行 / 同辈 / 配偶分类', () => {
    expect(atomKind('f')).toBe('up')
    expect(atomKind('m')).toBe('up')
    expect(atomKind('s')).toBe('down')
    expect(atomKind('d')).toBe('down')
    expect(atomKind('xb')).toBe('sibling')
    expect(atomKind('os')).toBe('sibling')
    expect(atomKind('w')).toBe('spouse')
    expect(atomKind('h')).toBe('spouse')
    expect(atomKind('partner')).toBe('spouse')
    expect(atomKind(null)).toBe('self')
  })
})

describe('pathTypeLabel', () => {
  it('已知类型给中文，未知原样返回，空值给占位符', () => {
    expect(pathTypeLabel('sibling')).toBe('兄弟姐妹')
    expect(pathTypeLabel('in-law')).toBe('姻亲')
    expect(pathTypeLabel('unresolved')).toBe('无路径')
    expect(pathTypeLabel('weird-type')).toBe('weird-type')
    expect(pathTypeLabel(null)).toBe('—')
  })
})

describe('buildPathText（完整关系路径）', () => {
  const base = { self: 'self', name: '张三' }

  const steps = buildPathSteps({
    relationCode: 'f,ob,s&o',
    baseName: base.name,
    targetName: '张伯山',
    memberIds: ['dad', 'uncle', 'cousin'],
    nameOf: (id) => ({ dad: '张老根', uncle: '张老伯', cousin: '张伯山' }[id] ?? null),
  })

  it('从「自己」起，用 → 串起各段关系词', () => {
    expect(buildPathText(steps)).toBe('自己 → 爸爸 → 哥哥 → 儿子')
  })

  it('withNames 时在中段标注真实姓名，无姓名的段只留关系词', () => {
    expect(buildPathText(steps, { withNames: true })).toBe(
      '自己 → 爸爸（张老根） → 哥哥（张老伯） → 儿子（张伯山）',
    )
  })

  it('selfLabel 可覆盖首段文案', () => {
    expect(buildPathText(steps, { selfLabel: '本人' })).toBe('本人 → 爸爸 → 哥哥 → 儿子')
  })

  it('空步骤返回空串', () => {
    expect(buildPathText([])).toBe('')
    expect(buildPathText(null)).toBe('')
  })
})

describe('buildPathSteps 的成员姓名', () => {
  it('memberIds 与 nameOf 能解析出中段姓名，缺失处回退为关系词', () => {
    const steps = buildPathSteps({
      relationCode: 'f,ob,s&o',
      baseName: '张大山',
      targetName: '张伯山',
      memberIds: ['dad', null, 'cousin'],
      nameOf: (id) => ({ dad: '张老根', cousin: '张伯山' }[id] ?? null),
    })
    // self 段不带 memberName（姓名由 baseName 承担）
    expect(steps.map((s) => s.memberName)).toEqual([null, '张老根', null, '张伯山'])
    // 中间缺姓名的那一段标题退回关系词
    expect(steps[2].title).toBe('哥哥')
    expect(steps[1].title).toBe('张老根')
    expect(steps[3].title).toBe('张伯山')
  })

  it('memberIds 长度不足时不报错', () => {
    const steps = buildPathSteps({ relationCode: 'f,ob', memberIds: [] })
    expect(steps).toHaveLength(3)
    expect(steps.every((s) => s.memberName === null)).toBe(true)
  })
})
