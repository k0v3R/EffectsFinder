/*
 * EffectsFinder — минимальный мост к CEP.
 * Сокращённая версия стандартного CSInterface.js от Adobe: оставлены только
 * методы, которые использует панель (evalScript, getSystemPath, getExtensionID).
 */

/** Конструктор без состояния. */
function CSInterface() {}

/** Выполнить ExtendScript в хосте (Premiere Pro) и вернуть результат строкой. */
CSInterface.prototype.evalScript = function (script, callback) {
  if (typeof callback !== 'function') {
    callback = function () {};
  }
  window.__adobe_cep__.evalScript(script, callback);
};

/** Системные пути хоста (значения как в стандартном CSInterface.js). */
CSInterface.prototype.getSystemPath = function (type) {
  var path = decodeURI(window.__adobe_cep__.getSystemPath(type));
  return path.replace(/^file:\/\/{2,3}/, '');
};

/** Идентификатор текущего расширения. */
CSInterface.prototype.getExtensionID = function () {
  return window.__adobe_cep__.getExtensionId();
};

/** Окружение хоста (тема, локаль и т.п.). */
CSInterface.prototype.getHostEnvironment = function () {
  return JSON.parse(window.__adobe_cep__.getHostEnvironment());
};

/** Константы системных путей (как в стандартном CSInterface.js). */
var SystemPath = {
  USER_DATA: 'userData',
  COMMON_FILES: 'commonFiles',
  MY_DOCUMENTS: 'myDocuments',
  APPLICATION: 'application',
  EXTENSION: 'extension',
  HOST_APPLICATION: 'hostApplication'
};
