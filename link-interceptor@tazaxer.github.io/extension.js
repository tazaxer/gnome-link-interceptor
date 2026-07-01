import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';

const INTERCEPTOR_ID = 'link-catcher.desktop';
const STATE_DIR = GLib.build_filenamev([GLib.get_home_dir(), '.config', 'link-catcher']);
const STATE_FILE = GLib.build_filenamev([STATE_DIR, 'original-browser.txt']);
const LOCAL_APPS_DIR = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share', 'applications']);
const MIMEAPPS_FILE = GLib.build_filenamev([GLib.get_home_dir(), '.config', 'mimeapps.list']);

function logPlugin(msg) {
    console.log(`[link-interceptor] ${msg}`);
}

function logPluginError(msg) {
    console.error(`[link-interceptor] ${msg}`);
}

// Run a command async — never block the compositor.
function runCommand(argv, callback) {
    let proc;
    try {
        proc = Gio.Subprocess.new(
            argv,
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
        );
    } catch (error) {
        logPluginError(`Failed to spawn ${argv[0]}: ${error.message}`);
        callback(false, '', error.message);
        return;
    }
    proc.communicate_utf8_async(null, null, (source, result) => {
        try {
            const [, stdout, stderr] = source.communicate_utf8_finish(result);
            callback(source.get_successful(), (stdout ?? '').trim(), (stderr ?? '').trim());
        } catch (error) {
            logPluginError(`Error reading output of ${argv[0]}: ${error.message}`);
            callback(false, '', error.message);
        }
    });
}

function readOriginalBrowser() {
    try {
        const [ok, contents] = GLib.file_get_contents(STATE_FILE);
        if (ok) {
            const value = new TextDecoder().decode(contents).trim();
            if (value)
                return value;
        }
    } catch (_e) {
        // No state file yet — nothing has ever been intercepted.
    }
    return 'firefox.desktop';
}

function saveOriginalBrowser(desktopId) {
    try {
        GLib.mkdir_with_parents(STATE_DIR, 0o755);
        GLib.file_set_contents(STATE_FILE, desktopId);
        logPlugin(`Saved original browser: ${desktopId}`);
    } catch (e) {
        logPluginError(`Failed to save original browser: ${e.message}`);
    }
}

/**
 * Write mimeapps.list directly as a fallback when xdg-settings fails.
 */
function writeMimeAppsFallback(target, callback) {
    try {
        let content = '';
        try {
            const [, bytes] = GLib.file_get_contents(MIMEAPPS_FILE);
            content = new TextDecoder().decode(bytes);
        } catch (_e) {
            content = '[Default Applications]\n';
        }

        for (const scheme of ['x-scheme-handler/http', 'x-scheme-handler/https']) {
            const re = new RegExp(`^${scheme}=.*$`, 'm');
            if (re.test(content))
                content = content.replace(re, `${scheme}=${target}`);
            else
                content = content.replace('[Default Applications]', `[Default Applications]\n${scheme}=${target}`);
        }

        GLib.file_set_contents(MIMEAPPS_FILE, content);
        logPlugin(`Wrote mimeapps.list fallback for ${target}`);

        runCommand(
            ['update-desktop-database', LOCAL_APPS_DIR],
            () => callback(true, '')
        );
    } catch (e) {
        callback(false, e.message);
    }
}

/**
 * Set the default browser via xdg-settings (all three keys).
 * Falls back to writing mimeapps.list directly if xdg-settings fails.
 */
function setDefaultBrowser(target, callback) {
    runCommand(['xdg-settings', 'set', 'default-url-scheme-handler', 'http', target], (ok1, _o, e1) => {
        runCommand(['xdg-settings', 'set', 'default-url-scheme-handler', 'https', target], (ok2, _o, e2) => {
            runCommand(['xdg-settings', 'set', 'default-web-browser', target], (ok3, _o, _e3) => {
                if (ok1 && ok2) {
                    logPlugin(`xdg-settings succeeded (web-browser key ok=${ok3})`);
                    callback(true, '');
                } else {
                    const err = e1 || e2 || 'xdg-settings returned non-zero';
                    logPlugin(`xdg-settings failed (${err}), falling back to mimeapps.list`);
                    writeMimeAppsFallback(target, callback);
                }
            });
        });
    });
}

const LinkInterceptorToggle = GObject.registerClass(
class LinkInterceptorToggle extends QuickSettings.QuickToggle {
    constructor() {
        super({
            title: 'Link Interceptor',
            // Icon installed to hicolor theme by install.sh:
            // ~/.local/share/icons/hicolor/scalable/actions/link-interceptor-symbolic.svg
            iconName: 'link-interceptor-symbolic',
            toggleMode: true,
        });

        this._busy = false;
        this.connect('clicked', () => this._onClicked());
        this._syncFromSystem();
    }

    _syncFromSystem() {
        runCommand(['xdg-settings', 'get', 'default-url-scheme-handler', 'http'], (ok, current) => {
            if (!ok) {
                logPluginError('Failed to get default url handler on load');
                return;
            }
            if (current && current !== INTERCEPTOR_ID)
                saveOriginalBrowser(current);
            this.checked = current === INTERCEPTOR_ID;
            logPlugin(`Sync from system: checked=${this.checked}, current=${current}`);
        });
    }

    _onClicked() {
        if (this._busy)
            return;
        this._busy = true;
        this.reactive = false;

        const target = this.checked ? INTERCEPTOR_ID : readOriginalBrowser();
        logPlugin(`Toggle clicked. Target: ${target}`);

        setDefaultBrowser(target, (success, err) => {
            this._busy = false;
            this.reactive = true;
            if (!success) {
                logPluginError(`Failed to set default browser to ${target}: ${err}`);
                Main.notify('Link Interceptor', `Failed to set browser: ${err}`);
            } else {
                logPlugin(`Successfully set default handler to ${target}`);
            }
        });
    }
});

const LinkInterceptorIndicator = GObject.registerClass(
class LinkInterceptorIndicator extends QuickSettings.SystemIndicator {
    constructor() {
        super();
        this._indicator = this._addIndicator();
        // Same custom icon name — shows in the top bar when active.
        this._indicator.icon_name = 'link-interceptor-symbolic';

        this._toggle = new LinkInterceptorToggle();
        this._toggle.bind_property(
            'checked', this._indicator, 'visible', GObject.BindingFlags.SYNC_CREATE);
        this.quickSettingsItems.push(this._toggle);
    }

    destroy() {
        this.quickSettingsItems.forEach(item => item.destroy());
        super.destroy();
    }
});

export default class LinkInterceptorExtension extends Extension {
    enable() {
        logPlugin('Enabling extension');
        this._indicator = new LinkInterceptorIndicator();
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        logPlugin('Disabling extension');
        // Safety net: never leave the user stuck without a real browser.
        runCommand(['xdg-settings', 'get', 'default-url-scheme-handler', 'http'], (ok, current) => {
            if (ok && current === INTERCEPTOR_ID) {
                const original = readOriginalBrowser();
                logPlugin(`Restoring original browser on disable: ${original}`);
                setDefaultBrowser(original, (success, err) => {
                    if (!success)
                        logPluginError(`Failed to restore browser on disable: ${err}`);
                });
            }
        });
        this._indicator?.destroy();
        this._indicator = null;
    }
}
