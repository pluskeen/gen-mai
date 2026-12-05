-- 农历原文 + 族谱日期偏好（增量迁移，可单独在 SQL Editor 执行）
-- trees.date_calendar：solar | lunar（默认公历）
-- members.birth_date_lunar / death_date_lunar：农历原文兜底（公历仍存 birth_date/death_date）

ALTER TABLE public.trees
  ADD COLUMN IF NOT EXISTS date_calendar text NOT NULL DEFAULT 'solar';

COMMENT ON COLUMN public.trees.date_calendar IS '族谱日期显示/输入偏好：solar=公历，lunar=农历';

-- 约束：仅允许 solar / lunar（已有列时用 DO 规避重复加约束）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trees_date_calendar_check'
  ) THEN
    ALTER TABLE public.trees
      ADD CONSTRAINT trees_date_calendar_check
      CHECK (date_calendar IN ('solar', 'lunar'));
  END IF;
END $$;

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS birth_date_lunar text,
  ADD COLUMN IF NOT EXISTS death_date_lunar text;

COMMENT ON COLUMN public.members.birth_date_lunar IS '农历出生原文兜底（与 birth_date 公历并存）';
COMMENT ON COLUMN public.members.death_date_lunar IS '农历去世原文兜底（与 death_date 公历并存）';
