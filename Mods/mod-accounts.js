(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  Loader.registerBundlePatcher("accounts", (scriptText, { messageFunction }) => {
    const insertAt = (str, idx, value) => str.slice(0, idx) + value + str.slice(idx);
    const signInFunction = scriptText.match(/function ([\w$]+)\(\w+\)\{\w+\(\w+\.token\)/)?.[1];
    const iconFunction = scriptText.match(/([\w.$]+)\(`0 0 24 24`/)?.[1];
    const titleAnchorPattern = /\(0,([\w$]+)\.(?:jsx|jsxs)\)\(`div`,\{className:`settings-title`,children:`ACCOUNT`\}\),/;

    if (
      !signInFunction ||
      !iconFunction ||
      !titleAnchorPattern.test(scriptText)
    ) {
      console.warn("[ModLoader:accounts] Anchor mismatch:", {
        signInFunction,
        iconFunction,
        titleFound: titleAnchorPattern.test(scriptText),
      });
      return scriptText;
    }

    scriptText += "\nlet accounts = [];\n";
    scriptText += `function loadAccounts() {
      for (const token of JSON.parse(localStorage.getItem('tokens') ?? "[]")) {
        if (!accounts.some(account => account.token === token)) {
          accounts.push({ token, name: "" });
        }
      }
      for (const account of accounts) {
        fetch('https://api.dashcraft.io/account', {
          headers: { Authorization: account.token }
        })
          .then(response => response.ok ? response.json() : null)
          .then(json => {
            if (json) account.name = json.username ?? json.name ?? account.name;
          })
          .catch(() => {});
      }
    }
    loadAccounts();\n`;

    scriptText = scriptText.replace(
      /localStorage\.setItem\(`token`,(\w+)\)/,
      `(localStorage.setItem(\`token\`,$1),
      localStorage.setItem(\`tokens\`,JSON.stringify(
        [...new Set(
          JSON.parse(localStorage.getItem(\`tokens\`) ?? "[]").concat([$1])
        )]
      )), loadAccounts())`
    );

    const accountTitleMatch = scriptText.match(titleAnchorPattern);
    if (!accountTitleMatch) {
      console.warn("[ModLoader:accounts] Account title anchor not found after replace.");
      return scriptText;
    }

    const jsxRuntime = accountTitleMatch[1];
    const jsxFn = `(0,${jsxRuntime}.jsx)`;
    const jsxsFn = `(0,${jsxRuntime}.jsxs)`;
    const location = accountTitleMatch.index + accountTitleMatch[0].length;

    const pasteIcon = '<path d="M9.5 2C8.67157 2 8 2.67157 8 3.5V4.5C8 5.32843 8.67157 6 9.5 6H14.5C15.3284 6 16 5.32843 16 4.5V3.5C16 2.67157 15.3284 2 14.5 2H9.5Z" fill="#FFFFFF"></path> <path fill-rule="evenodd" clip-rule="evenodd" d="M6.5 4.03662C5.24209 4.10719 4.44798 4.30764 3.87868 4.87694C3 5.75562 3 7.16983 3 9.99826V15.9983C3 18.8267 3 20.2409 3.87868 21.1196C4.75736 21.9983 6.17157 21.9983 9 21.9983H15C17.8284 21.9983 19.2426 21.9983 20.1213 21.1196C21 20.2409 21 18.8267 21 15.9983V9.99826C21 7.16983 21 5.75562 20.1213 4.87694C19.552 4.30764 18.7579 4.10719 17.5 4.03662V4.5C17.5 6.15685 16.1569 7.5 14.5 7.5H9.5C7.84315 7.5 6.5 6.15685 6.5 4.5V4.03662ZM7 13.75C6.58579 13.75 6.25 14.0858 6.25 14.5C6.25 14.9142 6.58579 15.25 7 15.25H15C15.4142 15.25 15.75 14.9142 15.75 14.5C15.75 14.0858 15.4142 13.75 15 13.75H7ZM7 17.25C6.58579 17.25 6.25 17.5858 6.25 18C6.25 18.4142 6.58579 18.75 7 18.75H12.5C12.9142 18.75 13.25 18.4142 13.25 18C13.25 17.5858 12.9142 17.25 12.5 17.25H7Z" fill="#FFFFFF"></path>';
    const copyIcon =
      '<path d="M320 448v40c0 13.255-10.745 24-24 24H24c-13.255 0-24-10.745-24-24V120c0-13.255 10.745-24 24-24h72v296c0 30.879 25.121 56 56 56h168zm0-344V0H152c-13.255 0-24 10.745-24 24v368c0 13.255 10.745 24 24 24h272c13.255 0 24-10.745 24-24V128H344c-13.2 0-24-10.8-24-24zm120.971-31.029L375.029 7.029A24 24 0 0 0 358.059 0H352v96h96v-6.059a24 24 0 0 0-7.029-16.97z"></path>';
    const trashIcon =
      '<path d="M2.5 1a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1H3v9a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V4h.5a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H10a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1H2.5zm3 4a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-1 0v-7a.5.5 0 0 1 .5-.5zM8 5a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-1 0v-7A.5.5 0 0 1 8 5zm3 .5v7a.5.5 0 0 1-1 0v-7a.5.5 0 0 1 1 0z"></path>';

    return insertAt(
      scriptText,
      location,
      `${jsxsFn}('div',{className:'username-row',children:[
        ${jsxFn}('select',{
          className:'dropdown',
          value: localStorage.getItem('token') ?? '',
          children: (accounts ?? []).map(account => ${jsxFn}('option',{value:account.token,children:account.name || account.token.slice(0, 12) + '...'},account.token)),
          onChange: (change) => {
            ${signInFunction}({token: change.target.value});
            window.location.reload();
          },
        }),
        ${jsxFn}('button',{
          type:'button',
          className:'icon-button',
          title:'remove',
          'aria-label':'remove',
          children: ${jsxFn}('img',{
            src: ${iconFunction}('-1 -1 18 18', '${trashIcon}'),
            alt:'remove',
            width:18,
            height:18,
          }),
          onClick: () => {
            const currentToken = localStorage.getItem('token');
            accounts = (accounts ?? []).filter(account => account.token !== currentToken);
            localStorage.setItem('tokens', JSON.stringify(accounts.map(account => account.token)));
            if (accounts.length > 0) {
              ${signInFunction}({token: accounts[0].token});
            } else {
              localStorage.removeItem('token');
            }
            window.location.reload();
          },
        }),
        ${jsxFn}('button',{
          type:'button',
          className:'icon-button',
          title:'copy',
          'aria-label':'copy',
          children: ${jsxFn}('img',{
            src: ${iconFunction}('-64 -32 576 576', '${copyIcon}'),
            alt:'copy',
            width:18,
            height:18,
          }),
          onClick: () => {
            navigator.clipboard.writeText(localStorage.getItem('token') ?? '');
            ${messageFunction ? `${messageFunction}('info', 'Copied token to clipboard.')` : ""};
          },
        }),
        ${jsxFn}('button',{
          type:'button',
          className:'icon-button',
          title:'paste',
          'aria-label':'paste',
          children: ${jsxFn}('img',{
            src: ${iconFunction}('0 0 24 24', '${pasteIcon}'),
            alt:'paste',
            width:18,
            height:18,
          }),
          onClick: async () => {
            const clipboard = await navigator.clipboard.readText();
            const tokens = clipboard.match(/\\w{36}\\.\\w{91}\\.[\\w\\-]{43}/g)?.filter(token => !(accounts ?? []).some(account => account.token === token)) ?? [];
            const newAccounts = (await Promise.all(
              tokens.map(token =>
                fetch('https://api.dashcraft.io/account', {headers: {Authorization: token}})
                  .then(response => response.ok ? response.json() : null)
                  .catch(() => null)
                  .then(account => account ? {token, name: account.username ?? account.name ?? ''} : null)
              )
            )).filter(Boolean);
            if (newAccounts.length === 0) {
              ${messageFunction || "console.warn"}('error', 'No valid token found in clipboard.');
              return;
            }
            accounts.push(...newAccounts);
            localStorage.setItem('tokens', JSON.stringify(
              [...new Set([...JSON.parse(localStorage.getItem('tokens') ?? "[]"), ...newAccounts.map(a => a.token)])]
            ));
            ${signInFunction}({token: newAccounts[0].token});
            window.location.reload();
          },
        }),
      ]}),`
    );
  });
})();
