import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * 统一页面容器：与 XiangHua 定稿一致 —— 最大宽度 1240px、左右 48px 留白。
 */
export function PageShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`max-w-[1240px] w-full mx-auto px-6 lg:px-12 ${className}`}>
      {children}
    </div>
  );
}

interface PageHeaderProps {
  kicker?: string;
  title: string;
  description?: ReactNode;
  /** 右侧操作区（搜索框、按钮等） */
  actions?: ReactNode;
  /** 传 false 隐藏返回链接；默认显示「← 返回首页」 */
  back?: boolean;
  backTo?: string;
  backLabel?: string;
}

/**
 * 统一页头：等宽小标 + 大标题 + 说明 + 右侧操作，底部 1px 细线。
 */
export function PageHeader({
  kicker,
  title,
  description,
  actions,
  back = true,
  backTo = '/',
  backLabel = '返回首页',
}: PageHeaderProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-line">
      <div className="min-w-0">
        {kicker && <div className="lbl">{kicker}</div>}
        <h1 className="mt-1.5 text-[24px] md:text-[26px] font-semibold tracking-[-0.02em] leading-tight text-text-primary">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 text-[13px] leading-6 text-text-secondary max-w-[64ch]">{description}</p>
        )}
      </div>
      <div className="flex items-center gap-3 flex-wrap md:flex-shrink-0">
        {actions}
        {back && (
          <Link to={backTo} className="cs-link text-xs whitespace-nowrap">
            ← {backLabel}
          </Link>
        )}
      </div>
    </div>
  );
}

interface SectionHeadProps {
  /** 两位序号，如 "01" */
  index?: string;
  /** 等宽英文小标 */
  kicker?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}

/**
 * 统一分区标题：序号 + 等宽小标 + 中文小标题 + 右侧操作。
 */
export function SectionHead({ index, kicker, title, description, action }: SectionHeadProps) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5">
      <div className="min-w-0">
        <div className="lbl flex items-center gap-2">
          {index && <span className="text-text-primary">{index}</span>}
          {index && kicker && <span className="w-4 h-px bg-line-strong" aria-hidden="true" />}
          {kicker && <span>{kicker}</span>}
        </div>
        <h2 className="mt-1.5 text-[17px] font-semibold tracking-[-0.01em] text-text-primary">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
