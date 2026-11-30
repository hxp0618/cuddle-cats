// 程序合成猫咪呼噜声
// 参考：家猫呼噜基频 26.3±1.95Hz（Frazer Sissom et al. 1991），呼气时比吸气高约 2.4Hz；
// 声音由喉部周期性"开合"调制气流产生 → 用 25~28Hz 的噪声脉冲串 + 声道共振滤波 + 呼吸包络来模拟。
function biquad(type, f, q, sr) {
  const w = 2 * Math.PI * f / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w)
  let b0, b1, b2
  if (type === 'bp') { b0 = a; b1 = 0; b2 = -a } else { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2 }
  const a0 = 1 + a, a1 = -2 * c, a2 = 1 - a
  const k = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  return x => { const y = k[0] * x + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y }
}

function synthPurr(sr, base = 26) {
  // 生成 3 个呼吸周期（呼气+吸气），首尾静音，可无缝循环
  const segs = []
  for (let i = 0; i < 3; i++) {
    segs.push({ dur: 1.45 + Math.random() * 0.3, f: base + 1.3, amp: 1, form: 260 })   // 呼气：更响、略高
    segs.push({ dur: 0.12, gap: true })
    segs.push({ dur: 1.05 + Math.random() * 0.25, f: base - 1.1, amp: 0.55, form: 380 }) // 吸气：较轻、偏"沙"
    segs.push({ dur: 0.16 + Math.random() * 0.1, gap: true })
  }
  const total = segs.reduce((s, x) => s + x.dur, 0), N = Math.floor(total * sr)
  const out = new Float32Array(N)
  const lp1 = biquad('lp', 1400, 0.7, sr), lp2 = biquad('lp', 900, 0.7, sr)
  let n = 0, phase = 0, pulseT = 1, pulseAmp = 1, f0 = base
  for (const s of segs) {
    const len = Math.floor(s.dur * sr)
    const bp = s.gap ? null : biquad('bp', s.form, 1.4, sr), bp2 = s.gap ? null : biquad('bp', s.form * 2.6, 2.2, sr)
    for (let i = 0; i < len && n < N; i++, n++) {
      let v = 0
      if (!s.gap) {
        const t = i / len
        const env = Math.pow(Math.sin(Math.PI * t), 0.6) * (0.85 + 0.15 * Math.sin(t * 9)) * s.amp
        phase += f0 / sr
        if (phase >= 1) { phase -= 1; pulseT = 0; pulseAmp = 0.7 + Math.random() * 0.5; f0 = s.f * (0.97 + Math.random() * 0.06) }
        const tp = pulseT / sr; pulseT++
        // 每一次喉部"拍打"：快速起音 + 指数衰减
        const pe = (1 - Math.exp(-tp / 0.0018)) * Math.exp(-tp / 0.011) * pulseAmp
        const noise = Math.random() * 2 - 1
        const body = bp(noise) * 3.2 + bp2(noise) * 0.9
        const thump = Math.sin(2 * Math.PI * 95 * tp) * Math.exp(-tp / 0.006)   // 胸腔低频"咚"
        const air = noise * 0.025                                              // 气流嘶声
        v = env * (pe * (body + thump * 0.6) + air)
      }
      out[n] = lp2(lp1(v))
    }
  }
  let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(out[i]))
  const fade = Math.floor(sr * 0.01)
  for (let i = 0; i < N; i++) { out[i] = out[i] / peak * 0.9; if (i < fade) out[i] *= i / fade; if (i > N - fade) out[i] *= (N - i) / fade }
  return out
}

class Purr {
  constructor() {
    this.vol = 0; this.target = 0; this.enabled = true
    try {
      wx.setInnerAudioOption && wx.setInnerAudioOption({ obeyMuteSwitch: false })
      const ctx = this.ctx = wx.createWebAudioContext()
      const sr = ctx.sampleRate || 44100
      const data = synthPurr(sr, 25 + Math.random() * 3)
      const buf = ctx.createBuffer(1, data.length, sr)
      buf.getChannelData(0).set(data)
      this.gain = ctx.createGain(); this.gain.gain.value = 0; this.gain.connect(ctx.destination)
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(this.gain); src.start()
    } catch (e) { console.warn('WebAudio 不可用', e); this.ctx = null }
  }
  set(level) { this.target = this.enabled ? level : 0 }
  tick() {
    if (!this.gain) return
    this.vol += (this.target - this.vol) * (this.target > this.vol ? 0.04 : 0.015)
    this.gain.gain.value = this.vol * 0.9
  }
  resume() { this.ctx && this.ctx.resume && this.ctx.resume() }
  suspend() { this.ctx && this.ctx.suspend && this.ctx.suspend() }
  destroy() { this.ctx && this.ctx.close && this.ctx.close() }
}
module.exports = { Purr, synthPurr }
