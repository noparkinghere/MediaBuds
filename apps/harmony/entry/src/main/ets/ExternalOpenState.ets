export class ExternalOpenState {
  static pendingUri: string = '';
  static pendingType: string = '';
  static onOpen: (() => void) | null = null;
}
