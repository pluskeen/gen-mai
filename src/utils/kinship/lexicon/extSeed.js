/**
 * 扩展原子最小手写集（设计 §4.3 表 2）。
 * 禁止走 oracle 引导。
 */

/** @type {Record<string, string[]>} */
export const EXT_LEXICON = {
  w: ['老婆'],
  h: ['老公'],

  ob: ['哥哥'],
  lb: ['弟弟'],
  os: ['姐姐'],
  ls: ['妹妹'],
  xb: ['哥哥', '弟弟'],
  xs: ['姐姐', '妹妹'],
  'ob#1': ['大哥'],
  'ob#2': ['二哥'],
  'ob#3': ['三哥'],
  'os#1': ['大姐'],
  'os#2': ['二姐'],
  'os#3': ['三姐'],
  'lb#1': ['弟弟'],
  'lb#2': ['二弟'],
  'lb#3': ['三弟'],
  'ls#1': ['妹妹'],
  'ls#2': ['二妹'],
  'ls#3': ['三妹'],

  'lb,s': ['侄子'],
  'lb,d': ['侄女'],
  'ls,s': ['外甥'],
  'ls,d': ['外甥女'],
  'ob,s': ['侄子'],
  'ob,d': ['侄女'],
  'os,s': ['外甥'],
  'os,d': ['外甥女'],
  'lb,s,s': ['侄孙'],
  'ls,s,s': ['外甥孙'],

  adopt_s: ['养子'],
  adopt_d: ['养女'],
  adopt_f: ['养父'],
  adopt_m: ['养母'],

  'f,step_w': ['继母'],
  'm,step_h': ['继父'],
  'w,step_s': ['继子'],
  'w,step_d': ['继女'],
  'h,step_s': ['继子'],
  'h,step_d': ['继女'],

  ex_w: ['前妻'],
  ex_h: ['前夫'],

  's,ex_w': ['前儿媳'],
  'd,ex_h': ['前女婿'],
  'f,ex_step_w': ['前继母'],

  partner: ['伴侣'],
  f_partner: ['父亲的伴侣'],
  m_partner: ['母亲的伴侣'],
  'f,f_partner': ['祖父的伴侣'],
  'f,f,f_partner': ['祖父的伴侣'],
  'm,m,step_h': ['继外祖父'],
  'f,f,step_w': ['继祖母'],
  'f,f,step_h': ['继祖父'],
  'f,m,step_h': ['继祖父'],
  'm,m,step_h': ['继外祖父'],
  'm,m,ex_step_h': ['继外祖父'],
  'm,f,step_w': ['继外祖母'],

  'f,ob,s,ex_w': ['前堂嫂'],
  'f,ob,s&o,ex_w': ['前堂嫂'],
  'f,xb,s&o,ex_w': ['前堂嫂'],
  'f,ob,s&l,ex_w': ['前堂弟媳'],
  'adopt_f,step_w': ['继母'],
  'f,f,ob,s&l': ['堂叔'],
  'f,f,ob,s&o': ['堂伯'],
  'f,f,f,ob,s&l': ['堂叔'],
  'f,f,f,ob,s&o': ['堂伯祖父'],
  'f,lb,s&l,ex_w': ['前堂弟媳'],
  'f,f,ob,d,s&o': ['堂姑表哥'],
  'f,f,ob,d,s&l': ['堂姑表弟'],
  'f,os,s,ex_w': ['前姑表嫂'],
  'ob,ex_w': ['前嫂子'],
  'lb,ex_w': ['前弟媳'],
  'os,ex_h': ['前姐夫'],
  'ls,ex_h': ['前妹夫'],
}

/** 表 2 必备 key 清单（构建脚本校验用） */
export const EXT_REQUIRED_KEYS = Object.keys(EXT_LEXICON)
