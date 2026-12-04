<template>
  <div class="bottom-actions">
    <!-- 专注看图：隐藏其余 UI，只留图谱 -->
    <div
      class="ba-btn"
      :class="{ 'is-active': focusMode }"
      :title="focusMode ? '退出专注（Esc）' : '专注看图'"
      @click="emit('update:focusMode', !focusMode)"
    >
      <el-icon>
        <View v-if="focusMode" />
        <Hide v-else />
      </el-icon>
    </div>
    <!-- 隐私政策 -->
    <div v-show="!focusMode" class="ba-btn" title="隐私政策" @click="privacyVisible = true">
      <el-icon><Document /></el-icon>
    </div>
    <!-- 意见反馈 -->
    <div v-show="!focusMode" class="ba-btn" title="意见反馈" @click="feedbackVisible = true">
      <el-icon><QuestionFilled /></el-icon>
    </div>
  </div>

  <!-- 隐私政策对话框 -->
  <PrivacyDialog v-model="privacyVisible" />

  <!-- 意见反馈对话框 -->
  <el-dialog
    v-model="feedbackVisible"
    title="意见反馈"
    width="340px"
    align-center
  >
    <div class="fb-intro">
      由于地区的差异和亲戚关系之间的复杂性，会存在一些错误的推导结果。如果您发现一些称谓无法正确推导，家谱数据有误，或者您有任何关于软件的建议和意见，请告诉我！
    </div>
    <div class="fb-body">
      <el-form :model="fbForm" label-position="top" size="default">
        <el-form-item label="您的昵称（可选）">
          <el-input
            v-model="fbForm.nickname"
            placeholder="匿名"
            maxlength="20"
          />
        </el-form-item>
        <el-form-item label="反馈内容">
          <el-input
            v-model="fbForm.content"
            type="textarea"
            :rows="4"
            placeholder="请输入您的问题或建议..."
            maxlength="500"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <el-button
        type="primary"
        :loading="fbSubmitting"
        :disabled="!fbForm.content.trim()"
        style="width: 100%"
        @click="submitFeedback"
        >提交</el-button
      >
      <div class="fb-qq-entry" @click="qqGroupVisible = true">
        也可以加入 QQ 交流群
      </div>
    </div>
  </el-dialog>

  <!-- QQ 群弹框 -->
  <el-dialog
    v-model="qqGroupVisible"
    title="QQ 交流群"
    width="260px"
    align-center
  >
    <div class="qq-notice">
      <span>⚠️ 入群通知：禁止讨论与软件需求和问题无关的话题。</span>
    </div>
        <div class="qr-wrap">
          <img src="/qq-group-qr.png" alt="QQ 群二维码" class="qr-img" />
        </div>
        <div class="qq-links">
          <div class="qq-number">群号：<a href="https://qm.qq.com/q/85rxKjZStW" target="_blank" rel="noopener">603951306</a></div>
        </div>
  </el-dialog>
</template>

<script setup>
import { Document, Hide, QuestionFilled, View } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { ref } from "vue";
import { isSupabaseConfigured, supabase } from "../../services/supabaseClient";
import PrivacyDialog from "../dialogs/PrivacyDialog.vue";

defineProps({
  focusMode: { type: Boolean, default: false },
});
const emit = defineEmits(["update:focusMode"]);

const privacyVisible = ref(false);
const feedbackVisible = ref(false);
const qqGroupVisible = ref(false);

// 静态二维码和链接，见 template 中的静态引用

const fbForm = ref({ nickname: "", content: "" });
const fbSubmitting = ref(false);

async function submitFeedback() {
  if (!fbForm.value.content.trim()) return;
  fbSubmitting.value = true;
  try {
    if (isSupabaseConfigured) {
      await supabase.from("feedback").insert({
        nickname: fbForm.value.nickname.trim() || null,
        content: fbForm.value.content.trim(),
      });
    }
    fbForm.value = { nickname: "", content: "" };
    feedbackVisible.value = false;
    ElMessage.success("感谢您的反馈！");
  } catch {
    ElMessage.error("提交失败，请稍后重试");
  } finally {
    fbSubmitting.value = false;
  }
}
</script>

<style scoped>
.bottom-actions {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 100;
  display: flex;
  flex-direction: row;
  gap: 8px;
}

.ba-btn {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.6);
  box-shadow: var(--gm-shadow-sm);
  cursor: pointer;
  color: var(--gm-text-muted);
  transition:
    box-shadow 0.2s,
    background 0.2s,
    color 0.2s;
}

.ba-btn .el-icon {
  font-size: 16px;
}

.ba-btn:hover {
  background: var(--gm-card-hover);
  box-shadow: var(--gm-shadow-md);
  color: var(--gm-text-primary);
}

.ba-btn.is-active {
  color: var(--gm-male, #3f5c6e);
  border-color: rgba(63, 92, 110, 0.45);
  background: var(--gm-male-bg, #e8ece8);
}

/* 反馈弹框内容 */
.fb-intro {
  margin: 4px 0 12px;
  padding: 10px 12px;
  border: 1px solid rgba(200, 196, 188, 0.7);
  border-radius: 10px;
  background: linear-gradient(
    180deg,
    rgba(255, 252, 246, 0.92),
    rgba(249, 244, 234, 0.92)
  );
  color: var(--gm-text-secondary);
  font-size: 13px;
  line-height: 1.7;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7);
}

.fb-body {
  padding: 2px 0;
}
.fb-qq-entry {
  margin-top: 12px;
  text-align: center;
  font-size: 12px;
  color: var(--gm-relation);
  cursor: pointer;
  text-decoration: underline;
}
.fb-qq-entry:hover {
  color: #4a8070;
}

.qq-notice {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  background: #fffbe6;
  border: 1px solid #ffe58f;
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 12px;
  font-size: 12px;
  color: #875800;
  line-height: 1.5;
}

.qr-wrap {
  display: flex;
  justify-content: center;
  padding: 8px 0 4px;
}
.qr-img {
  width: 200px;
  height: 200px;
  object-fit: contain;
  border-radius: 8px;
}
.qq-links {
  margin-top: 8px;
  text-align: center;
  font-size: 13px;
}
.qq-links .join-link {
  color: var(--gm-relation);
  text-decoration: underline;
}
.qq-number {
  margin-top: 6px;
  color: var(--gm-text-muted);
}
</style>
