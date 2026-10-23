import { UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { ExternalOpenState } from '../ExternalOpenState';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want): void { this.acceptExternalOpen(want); }
  onNewWant(want: Want): void { this.acceptExternalOpen(want); }

  private acceptExternalOpen(want: Want): void {
    if (want.action !== 'ohos.want.action.viewData' || !want.uri) return;
    ExternalOpenState.pendingUri = want.uri;
    ExternalOpenState.pendingType = want.type || '';
    if (ExternalOpenState.onOpen) ExternalOpenState.onOpen();
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/SharedWeb');
  }
}
