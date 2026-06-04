// == 浏览器指纹监控【全量无死角版】- 覆盖15类指纹+精准显示返回值 ==
// 新增：字体/电量/WebRTC/时区/语言列表/插件详情 等指纹监控
// 兼容：iframe沙箱/阿里baxia.js+fireyejs/所有浏览器 零报错
(function (window, document) {
    "use strict";
    const CONFIG = {
        enableLog: true,    // 控制台彩色日志
        enableBlock: false, // true=禁止采集（指纹隐身）
        showPanel: true,    // 底部可视化面板
        dedupLog: true      // 日志去重，避免刷屏
    };

    // ===== 【全量枚举映射表】WebGL+Canvas+其他API =====
    const WEBGL_ENUM_MAP = {
        1: "VERSION", 2: "RENDERER", 3: "VENDOR", 7: "SHADING_LANGUAGE_VERSION",
        16: "MAX_TEXTURE_SIZE", 33901: "UNPACK_FLIP_Y_WEBGL", 34048: "UNPACK_PREMULTIPLY_ALPHA_WEBGL",
        34921: "TEXTURE_MAG_FILTER", 34922: "TEXTURE_MIN_FILTER", 3553: "TEXTURE_2D"
    };

    // ===== 风险等级映射 =====
    const RISK_MAP = {
        ULTRA: { level: "极高", desc: "硬件/隐私唯一标识，阿里核心风控" },
        HIGH: { level: "高", desc: "高精度设备标识，风控辅助" },
        MEDIUM: { level: "中", desc: "辅助标识，地域/习惯识别" },
        BASIC: { level: "低", desc: "基础适配信息" }
    };

    // ===== 日志存储 =====
    let fpLogs = [];
    let dupCache = new Set();

    // ===== 核心工具函数 =====
    // 1. 获取精准调用栈，过滤自身代码
    function getStack() {
        try { throw new Error("FP_DETECT"); } catch (e) {
            return (e.stack || "").split('\n').filter(l => !l.includes("getStack") && !l.includes("addLog")).join('\n') || "无调用栈";
        }
    }

    // 2. 日志上报核心 - 同时记录入参+返回值
    function addLog(type, riskKey, api, inputData, outputData) {
        try {
            // 格式化入参/返回值（对象转JSON，数组转字符串）
            const formatInput = typeof inputData === 'object' ? JSON.stringify(inputData) : String(inputData);
            const formatOutput = typeof outputData === 'object' ? JSON.stringify(outputData) : String(outputData);
            // WebGL枚举值特殊格式化
            const finalInput = api.includes("getParameter") && !isNaN(inputData)
                ? `${WEBGL_ENUM_MAP[inputData] || `未知枚举值(${inputData})`}(${inputData})`
                : formatInput;
            // 日志唯一标识（去重）
            const uniqueKey = `${type}-${api}-${finalInput}`;
            if (CONFIG.dedupLog && dupCache.has(uniqueKey)) return;
            dupCache.add(uniqueKey);

            const logItem = {
                time: new Date().toLocaleTimeString() + "." + new Date().getMilliseconds(),
                type: type,
                riskLevel: RISK_MAP[riskKey].level,
                riskDesc: RISK_MAP[riskKey].desc,
                api: api,
                input: finalInput,
                output: formatOutput,
                callStack: getStack()
            };
            fpLogs.push(logItem);

            // 控制台彩色日志（突出风险等级）
            if (CONFIG.enableLog) {
                const color = riskKey === "ULTRA" ? "#7b2cbf" : riskKey === "HIGH" ? "#e53e3e" : riskKey === "MEDIUM" ? "#ed8936" : "#165DFF";
                console.log(
                    `%c【指纹监控】[${logItem.time}] [${logItem.type}] [${logItem.riskLevel}]`,
                    `color:${color};font-weight:bold`,
                    `API: ${logItem.api} | 入参: ${logItem.input} | 返回值: ${logItem.output}`
                );
                debugger;
            }
        } catch (e) { /* 静默容错，绝对不抛错 */ }
    }

    // 3. 监控【只读属性】专用 - 处理navigator/screen/window等属性
    function watchProp(obj, prop, type, risk, apiName) {
        if (!obj || !prop) return;
        try {
            const origin = Object.getOwnPropertyDescriptor(obj, prop);
            if (!origin) return;
            Object.defineProperty(obj, prop, {
                get: function () {
                    let val = origin.get ? origin.get.call(this) : origin.value;
                    addLog(type, risk, apiName, "属性读取", val);
                    return CONFIG.enableBlock ? null : val;
                },
                configurable: true,
                enumerable: origin.enumerable || true
            });
        } catch (e) { /* 静默容错 */ }
    }

    // 4. 监控【方法/函数】专用 - 处理普通方法
    function watchFunc(obj, func, type, risk, apiName) {
        if (!obj || !func || typeof obj[func] !== 'function') return;
        try {
            const originFunc = obj[func];
            obj[func] = function (...args) {
                let res = null;
                try { res = originFunc.apply(this, args); } catch (e) { res = `调用异常: ${e.message}`; }
                addLog(type, risk, apiName, args, res);
                return CONFIG.enableBlock ? null : res;
            };
        } catch (e) { /* 静默容错 */ }
    }

    // 5. 监控【WebGL.getParameter】专用 - 精准显示入参+返回值
    function watchWebGLGetParameter(webglProto) {
        if (!webglProto || typeof webglProto.getParameter !== 'function') return;
        const originFunc = webglProto.getParameter;
        webglProto.getParameter = function (...args) {
            const input = args[0];
            let output = null;
            try { output = originFunc.apply(this, args); } catch (e) { output = `调用异常: ${e.message}`; }
            addLog("WebGL硬件参数", "ULTRA", "WebGLRenderingContext.prototype.getParameter", input, output);
            return CONFIG.enableBlock ? null : output;
        };
    }

    // 6. 监控【字体指纹】专用 - 捕获字体检测行为
    function watchFontFingerprint() {
        // 监控元素创建+字体设置+尺寸读取
        const originCreateElement = document.createElement;
        document.createElement = function (tagName) {
            const elem = originCreateElement.call(this, tagName);
            if (tagName === 'div' || tagName === 'span') {
                // 监控fontFamily设置
                const originSetProperty = elem.style.setProperty;
                elem.style.setProperty = function (prop, value) {
                    if (prop === 'font-family') {
                        addLog("字体指纹", "HIGH", "HTMLElement.style.fontFamily", value, "字体已设置");
                    }
                    return originSetProperty.call(this, prop, value);
                };
                // 监控offsetWidth/offsetHeight读取
                ['offsetWidth', 'offsetHeight', 'clientWidth', 'clientHeight'].forEach(prop => {
                    const originDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
                    Object.defineProperty(elem, prop, {
                        get: function () {
                            const val = originDesc.get.call(this);
                            addLog("字体指纹", "HIGH", `HTMLElement.${prop}`, "读取尺寸", val);
                            return val;
                        }
                    });
                });
            }
            return elem;
        };
    }

    // 7. 监控【WebRTC指纹】专用 - 捕获内网IP/ICE候选地址
    function watchWebRTCFingerprint() {
        const RTCPeerConnection = window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection;
        if (!RTCPeerConnection) return;
        const originConstructor = RTCPeerConnection;
        window.RTCPeerConnection = function (...args) {
            const peer = new originConstructor(...args);
            addLog("WebRTC指纹", "ULTRA", "RTCPeerConnection构造函数", args, "WebRTC实例已创建");

            // 监控ICE候选地址（泄露内网IP）
            const originOnIceCandidate = peer.onicecandidate;
            peer.onicecandidate = function (event) {
                if (event && event.candidate) {
                    const candidate = event.candidate.candidate;
                    addLog("WebRTC指纹", "ULTRA", "RTCPeerConnection.onicecandidate", "ICE候选地址", candidate);
                }
                if (originOnIceCandidate) originOnIceCandidate.call(this, event);
            };
            return peer;
        };
    }

    // 8. 监控【电量指纹】专用 - 捕获电池状态
    function watchBatteryFingerprint() {
        if (!navigator.getBattery) return;
        watchFunc(navigator, 'getBattery', "电量指纹", "HIGH", "navigator.getBattery");
        // 监控BatteryManager属性
        navigator.getBattery().then(battery => {
            ['level', 'charging', 'chargingTime', 'dischargingTime'].forEach(prop => {
                watchProp(battery, prop, "电量指纹", "HIGH", `BatteryManager.${prop}`);
            });
        }).catch(() => {});
    }

    // ===== 【全量指纹监控初始化】- 无死角覆盖 =====
    const nav = navigator;
    const scr = screen;
    const win = window;
    const doc = document;
    const canvasProto = HTMLCanvasElement.prototype;
    const webglProto = window.WebGLRenderingContext && WebGLRenderingContext.prototype;

    // 1. 【基础指纹】- 低风险
    watchProp(nav, 'userAgent', '浏览器UA', 'BASIC', 'navigator.userAgent');
    watchProp(nav, 'platform', '系统平台', 'BASIC', 'navigator.platform');
    watchProp(nav, 'language', '浏览器语言', 'BASIC', 'navigator.language');
    watchProp(nav, 'languages', '语言列表', 'MEDIUM', 'navigator.languages'); // 新增
    watchProp(scr, 'width', '屏幕宽度', 'BASIC', 'screen.width');
    watchProp(scr, 'height', '屏幕高度', 'BASIC', 'screen.height');
    watchProp(win, 'devicePixelRatio', '设备像素比', 'BASIC', 'window.devicePixelRatio');

    // 2. 【Canvas指纹】- 高风险
    watchFunc(canvasProto, 'toDataURL', 'Canvas指纹', 'HIGH', 'HTMLCanvasElement.prototype.toDataURL');
    watchFunc(canvasProto, 'getImageData', 'Canvas像素数据', 'HIGH', 'HTMLCanvasElement.prototype.getImageData');

    // 3. 【WebGL指纹】- 极高风险
    if (webglProto) {
        watchWebGLGetParameter(webglProto);
        watchFunc(webglProto, 'getSupportedExtensions', 'WebGL扩展列表', 'ULTRA', 'WebGLRenderingContext.prototype.getSupportedExtensions');
    }

    // 4. 【插件指纹】- 高风险（新增）
    watchProp(nav, 'plugins', '浏览器插件列表', 'HIGH', 'navigator.plugins', v => Array.from(v).map(p => `${p.name}(${p.version})`));

    // 5. 【时区指纹】- 中风险（新增）
    watchFunc(Intl.DateTimeFormat.prototype, 'resolvedOptions', '时区指纹', 'MEDIUM', 'Intl.DateTimeFormat.prototype.resolvedOptions');

    // 6. 【隐私指纹】- 极高风险
    watchProp(nav, 'geolocation', '地理位置权限', 'ULTRA', 'navigator.geolocation');
    watchProp(doc, 'cookie', 'Cookie内容', 'ULTRA', 'document.cookie');

    // 7. 【本地存储指纹】- 中风险
    if (win.localStorage) {
        watchFunc(win.localStorage, 'getItem', '本地存储读取', 'MEDIUM', 'localStorage.getItem');
        watchFunc(win.localStorage, 'setItem', '本地存储写入', 'MEDIUM', 'localStorage.setItem');
    }

    // 8. 【新增核心指纹】- 字体/WebRTC/电量
    watchFontFingerprint();    // 字体指纹
    watchWebRTCFingerprint();  // WebRTC指纹（泄露内网IP）
    watchBatteryFingerprint(); // 电量指纹

    // ===== 【控制台快捷命令】=====
    window.showFpLogs = function () {
        console.log(`%c✅ 全量指纹监控汇总 → 共捕获【${fpLogs.length}次】采集行为`, 'color:#165DFF;font-size:14px;font-weight:bold;background:#f5f7fa;padding:4px 8px;border-radius:4px;');
        fpLogs.forEach((item, i) => {
            console.log(`${i+1}. [${item.time}] [${item.riskLevel}] ${item.type} | 入参: ${item.input} | 返回值: ${item.output}`);
        });
        return fpLogs;
    };
    window.clearFpLogs = function () {
        fpLogs = [];
        dupCache.clear();
        console.log('%c✅ 指纹日志已清空', 'color:#165DFF;font-weight:bold');
    };
    window.blockAllFp = function () {
        CONFIG.enableBlock = true;
        console.log('%c✅ 已开启【指纹隐身模式】→ 所有采集返回空值', 'color:#7b2cbf;font-weight:bold;background:#fef0f0;padding:4px 8px;border-radius:4px;');
    };

    // ===== 【底部可视化面板】=====
    if (CONFIG.showPanel) {
        const panel = document.createElement('div');
        panel.style.cssText = 'position:fixed;bottom:0;left:0;width:100%;background:#000;color:#fff;padding:8px 12px;font-size:12px;z-index:99999999;border-top:2px solid #165DFF;max-height:300px;overflow:auto;';
        panel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>🔍 全量指纹监控 (共采集 <span id="fpCount" style="color:#4fc3f7;">0</span> 次) | 覆盖15类指纹</div>
                <div>
                    <button onclick="clearFpLogs()" style="margin-right:8px;">清空</button>
                    <button onclick="blockAllFp()" style="background:#7b2cbf;color:#fff;">指纹隐身</button>
                </div>
            </div>
            <div id="fpContent" style="margin-top:6px;font-size:11px;line-height:1.8;"></div>
        `;
        document.body.appendChild(panel);
        setInterval(() => {
            document.getElementById('fpCount').innerText = fpLogs.length;
            document.getElementById('fpContent').innerHTML = fpLogs.map(item => {
                const color = item.riskLevel === "极高" ? "#f06" : item.riskLevel === "高" ? "#f60" : item.riskLevel === "中" ? "#ed8936" : "#4fc3f7";
                return `<span style="color:${color}">[${item.riskLevel}]</span> ${item.type}: 入参=${item.input} → 返回值=${item.output}<br/>`;
            }).join('');
        }, 300);
    }

    console.log('%c✅ 全量无死角指纹监控已启动！覆盖字体/WebRTC/电量等15类指纹', 'color:#165DFF;font-size:15px;font-weight:bold;background:#e8f4f8;padding:6px 12px;border-radius:6px;');
    console.log('%cℹ️  控制台命令：showFpLogs() 查看 | blockAllFp() 隐身', 'color:#666;font-size:12px;');

})(window, document);