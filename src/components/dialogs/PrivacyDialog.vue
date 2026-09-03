<template>
  <el-dialog
    :model-value="modelValue"
    title="隐私政策"
    width="560px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="privacy-content">
      <p class="privacy-update">更新日期：2026 年 3 月</p>

      <p>欢迎使用<strong>根脉</strong>（以下简称「本应用」）。我们深知个人信息对你的重要性，本政策说明我们收集哪些信息、如何使用与存储，以及你的权利。</p>

      <h3>一、我们收集的信息</h3>
      <h4>1. 账户信息</h4>
      <p>注册时，我们收集你的<strong>电子邮箱地址</strong>和登录密码（密码经加密处理后存储，我们无法获取明文）。你可自愿设置昵称作为显示名称。</p>

      <h4>2. 族谱成员信息</h4>
      <p>你在使用本应用时，可自主录入家族成员的以下信息：</p>
      <ul>
        <li>姓名、性别</li>
        <li>出生日期、去世日期</li>
        <li>手机号码</li>
        <li>头像（图片链接地址）</li>
        <li>备注</li>
        <li>家族关系（父母、子女、配偶等）</li>
      </ul>
      <p>以上信息均由你主动填写，本应用不会自动采集。</p>

      <h3>二、信息的存储与安全</h3>
      <p>本应用的云端同步功能由 <strong>Supabase</strong> 提供。你的账户信息与族谱数据加密传输，并通过行级安全策略（RLS）隔离存储——每位用户只能访问自己的数据。</p>
      <p>族谱数据同时缓存在你的设备本地（浏览器 localStorage）。你可在退出登录时选择清除本地数据。</p>

      <h3>三、信息的使用</h3>
      <p>我们收集的信息仅用于：</p>
      <ul>
        <li>提供账户登录与云端同步服务</li>
        <li>在多设备间同步你的族谱数据</li>
      </ul>
      <p>我们<strong>不会</strong>将你的个人信息出售、出租或提供给任何第三方，也不用于广告目的。</p>

      <h3>四、族谱分享功能</h3>
      <p>你可以自愿生成分享链接，将族谱以只读方式分享给他人。分享时你可以选择隐藏手机号、出生日期、备注等敏感字段。持有链接的任何人均可访问分享内容，请谨慎使用此功能。你可以随时撤销分享链接。</p>

      <h3>五、第三方服务</h3>
      <p>本应用使用以下第三方服务：</p>
      <ul>
        <li><strong>Supabase</strong>：数据库、身份认证及云函数服务</li>
      </ul>
      <p>本应用不集成任何广告、埋点统计或其他追踪服务。</p>

      <h3>六、你的权利</h3>
      <p>你可以随时：</p>
      <ul>
        <li>在账户设置中修改昵称或密码</li>
        <li>退出登录并选择清除本地数据</li>
        <li>在账户设置中注销账号，这将永久删除你的账号及云端所有族谱数据</li>
      </ul>

      <h3>七、联系我们</h3>
      <p>如对本隐私政策有任何疑问，欢迎通过意见反馈渠道联系我们。</p>
    </div>

    <template #footer>
      <el-button type="primary" @click="$emit('update:modelValue', false)">我已阅读</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
defineProps({ modelValue: { type: Boolean, default: false } })
defineEmits(['update:modelValue'])
</script>

<style scoped>
.privacy-content {
  max-height: 60vh;
  overflow-y: auto;
  padding-right: 4px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--gm-text-primary);
}

.privacy-update {
  color: var(--gm-text-muted);
  font-size: 12px;
  margin-bottom: 12px;
}

.privacy-content h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 18px 0 6px;
  color: var(--gm-text-primary);
}

.privacy-content h4 {
  font-size: 13px;
  font-weight: 600;
  margin: 10px 0 4px;
  color: var(--gm-text-primary);
}

.privacy-content p {
  margin: 4px 0 8px;
}

.privacy-content ul {
  margin: 4px 0 8px;
  padding-left: 20px;
}

.privacy-content li {
  margin: 2px 0;
}

.privacy-content strong {
  color: var(--gm-text-primary);
}
</style>
