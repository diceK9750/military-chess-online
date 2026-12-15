import { Component, Suspense, type ReactNode } from 'react';

/** A dropped connection while loading an optional panel must not unmount a match. */
export class OptionalPanel extends Component<{children:ReactNode; title:string; close():void}, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    const {title,children,close}=this.props;
    if (this.state.failed) return <div className="panel-failure" role="alert">
      <span>{title}を表示できません。通信を確認してからページを再読込してください。</span>
      <button onClick={close}>閉じる</button>
    </div>;
    return <Suspense fallback={<span className="panel-loading" role="status">{title}を開いています…</span>}>{children}</Suspense>;
  }
}
