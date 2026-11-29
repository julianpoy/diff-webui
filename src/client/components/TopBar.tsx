import {
  Ellipsis,
  FolderTree,
  Menu as MenuIcon,
  MessageSquare,
  RefreshCw,
  Search,
  TextSearch,
} from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Menu, useMenu, type MenuEntry } from './Menu.tsx';

interface TopBarProps {
  title: string;
  subtitle: string;
  onOpenDrawer: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  stale: boolean;
  commentCount: number;
  onOpenReview: () => void;
  menuItems: MenuEntry[];
  progress: number;
  onFind: () => void;
  onSearchRepo: () => void;
  onOpenTree: () => void;
  findBar: ReactNode;
  ref?: Ref<HTMLElement>;
}

export function TopBar(props: TopBarProps) {
  const menu = useMenu();
  return (
    <header className="topbar" ref={props.ref}>
      <div className="topbar-inner">
        <button
          type="button"
          className="icon-button topbar-menu"
          aria-label="Open files and worktrees"
          onClick={props.onOpenDrawer}
        >
          <MenuIcon size={22} />
        </button>
        <button
          type="button"
          className="topbar-title"
          onClick={props.onOpenDrawer}
        >
          <span className="topbar-branch">{props.title}</span>
          <span className="topbar-subtitle">{props.subtitle}</span>
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="All files"
          title="All files"
          onClick={props.onOpenTree}
        >
          <FolderTree size={20} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Find in diff"
          onClick={props.onFind}
        >
          <Search size={20} />
        </button>
        <button
          type="button"
          className="icon-button wide-only"
          aria-label="Search repo"
          onClick={props.onSearchRepo}
        >
          <TextSearch size={20} />
        </button>
        <button
          type="button"
          className={`icon-button${props.stale ? ' stale' : ''}`}
          aria-label={
            props.stale ? 'Refresh, new changes available' : 'Refresh'
          }
          onClick={props.onRefresh}
        >
          <RefreshCw
            size={20}
            className={props.refreshing ? 'spin' : undefined}
          />
          {props.stale ? <span className="dot" aria-hidden="true" /> : null}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={`Review, ${props.commentCount} comments`}
          onClick={props.onOpenReview}
        >
          <MessageSquare size={20} />
          {props.commentCount > 0 ? (
            <span className="count-badge">{props.commentCount}</span>
          ) : null}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="More"
          aria-haspopup="menu"
          aria-expanded={menu.open}
          onClick={(event) => menu.toggle(event.currentTarget)}
        >
          <Ellipsis size={20} />
        </button>
      </div>
      {props.findBar}
      <div className="topbar-progress" aria-hidden="true">
        <div
          className="topbar-progress-fill"
          style={{ transform: `scaleX(${props.progress})` }}
        />
      </div>
      {props.refreshing ? (
        <div className="topbar-loading" aria-hidden="true" />
      ) : null}
      <Menu
        anchor={menu.anchor}
        open={menu.open}
        items={props.menuItems}
        onClose={menu.close}
        label="More actions"
      />
    </header>
  );
}
