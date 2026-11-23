export const APP_BUILD_NUMBER: number =
  typeof __APP_BUILD_NUMBER__ !== 'undefined' && Number.isFinite(__APP_BUILD_NUMBER__)
    ? __APP_BUILD_NUMBER__
    : 1;

export const APP_BUILD_VERSION: string =
  typeof __APP_BUILD_VERSION__ !== 'undefined' && __APP_BUILD_VERSION__
    ? __APP_BUILD_VERSION__
    : `1.0.${APP_BUILD_NUMBER}`;

export const APP_BUILD_TIME: string =
  typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : '';
