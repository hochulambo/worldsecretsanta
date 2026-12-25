import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { dictionaries, messageKeys } from "../src/i18n/messages";
import { LOCALES, localeHref, negotiateLocale, stripLocalePrefix } from "../src/i18n/locales";
import { translateServerError } from "../src/i18n/server-errors";
import { formatCount, plural } from "../src/i18n/translate";
import { graphemeLength } from "../src/lib/text-length";
import { parseNickname, parseWishBody, publicTextIssue } from "../src/lib/sanitize";
import { signInMessage } from "../src/lib/config";

describe("translations", () => {
  it("fails when any language is missing a key or leaves it empty", () => {
    const keys = messageKeys().slice().sort();
    expect(keys.length).toBeGreaterThan(100);
    for (const locale of LOCALES) {
      const table = dictionaries[locale];
      expect(Object.keys(table).sort(), locale).toEqual(keys);
      for (const key of keys) {
        expect(typeof table[key], `${locale} ${key}`).toBe("string");
        // A few glue keys are intentionally blank so a link can start the sentence.
        if (key !== "charity.cryptoBefore") {
          expect(table[key].trim(), `${locale} ${key}`).not.toBe("");
        }
      }
    }
  });

  it("keeps money and safety facts the same in every language", () => {
    for (const locale of LOCALES) {
      const table = dictionaries[locale];
      expect(table["gift.tipNote"]).toMatch(/not charity|不是慈善|दान नहीं|не являются благотворительностью/);
      expect(table["gift.irreversible"]).toMatch(/cannot be reversed|无法撤销|वापस नहीं|нельзя отменить/);
      expect(table["charity.onSite"]).toContain("0.01");
      expect(table["free.kicker"]).toMatch(/100/);
      expect(table["footer.rules"]).toContain("World Secret Santa");
      expect(table["meta.title"]).toBe("World Secret Santa");
    }
  });

  it("negotiates the first-visit language and keeps English URLs unprefixed", () => {
    expect(negotiateLocale("zh-CN,zh;q=0.9,en;q=0.8")).toBe("zh-CN");
    expect(negotiateLocale("hi-IN,hi;q=0.9")).toBe("hi");
    expect(negotiateLocale("ru-RU,ru;q=0.9,en;q=0.5")).toBe("ru");
    expect(negotiateLocale("fr-FR,fr;q=0.9")).toBe("en");
    expect(negotiateLocale(null)).toBe("en");
    expect(localeHref("en", "/wish/abc")).toBe("/wish/abc");
    expect(localeHref("zh-CN", "/wish/abc")).toBe("/zh-CN/wish/abc");
    expect(stripLocalePrefix("/ru/granted/xyz")).toEqual({ locale: "ru", path: "/granted/xyz" });
    expect(stripLocalePrefix("/wish/abc")).toEqual({ locale: null, path: "/wish/abc" });
  });

  it("translates server errors and leaves the signed wallet message in English", () => {
    expect(translateServerError("ru", "Wish not found.")).toBe(dictionaries.ru["error.wishMissing"]);
    expect(translateServerError("hi", "Amount must be at least 0.01 SOL.")).toContain("0.01");
    expect(translateServerError("zh-CN", "This wish cannot be posted.")).toBe(
      dictionaries["zh-CN"]["error.wishBlocked"],
    );
    const message = signInMessage({
      wallet: "Wallet111",
      nonce: "n",
      issuedAt: "2026-12-24T00:00:00.000Z",
      origin: "https://worldsecretsanta.xyz",
    });
    expect(message).toContain("World Secret Santa wants you to sign in with your Solana wallet.");
    expect(message).not.toMatch(/[\u0400-\u04FF\u0900-\u097F\u4E00-\u9FFF]/);
  });

  it("counts Chinese, Devanagari, and Cyrillic wishes by visible characters", () => {
    const chinese = "我想要一本新的故事书过圣诞";
    const hindi = "मुझे सर्दियों के लिए गरम कंबल चाहिए";
    const russian = "Хочу тёплые варежки к празднику";
    expect(graphemeLength(chinese)).toBe([...chinese].length);
    expect("error" in parseWishBody(chinese)).toBe(false);
    expect("error" in parseWishBody(hindi)).toBe(false);
    expect("error" in parseWishBody(russian)).toBe(false);
    expect(parseNickname("मीरा")).toBe("मीरा");
    expect(parseNickname("李雷")).toBe("李雷");
    expect(parseNickname("Маша")).toBe("Маша");
    expect(publicTextIssue("这是诈骗请转账")).toBeTruthy();
    expect(publicTextIssue("यह धोखाधड़ी है")).toBeTruthy();
    expect(publicTextIssue("это мошенничество")).toBeTruthy();
    expect(en["form.wish"]).toBe("Your wish");
    expect(graphemeLength("क्ष")).toBe(1);
  });

  it("links the Toys for Tots source words that name the charity X post", () => {
    expect(dictionaries.en["charity.sourceLink"]).toMatch(/X post/);
    expect(dictionaries.en["charity.toysSourceLink"]).toMatch(/X post/);
    expect(dictionaries.ru["charity.sourceLink"]).toMatch(/пост фонда в X/);
    expect(dictionaries.ru["charity.toysSourceLink"]).toMatch(/поста фонда в X/);
    expect(dictionaries["zh-CN"]["charity.sourceLink"]).toMatch(/X 帖子/);
    expect(dictionaries["zh-CN"]["charity.toysSourceLink"]).toMatch(/X 帖子/);
    expect(dictionaries.hi["charity.sourceLink"]).toMatch(/X पोस्ट/);
    expect(dictionaries.hi["charity.toysSourceLink"]).toMatch(/X पोस्ट/);
  });

  it("keeps Russian visitor copy on informal ты", () => {
    const formal = /(^|[^А-Яа-яЁё])(вы|вас|вам|вами|ваш|ваша|ваше|ваши|вашего|вашей|вашим|вашу|ваших|вашими)(?=[^А-Яа-яЁё]|$)/i;
    for (const [key, value] of Object.entries(dictionaries.ru)) {
      expect(value, key).not.toMatch(formal);
    }
  });

  it("translates Santa's Nice List in every language", () => {
    expect(dictionaries.en["nav.niceList"]).toBe("Nice List");
    expect(dictionaries.ru["nav.niceList"]).toBe("Список Санты");
    expect(dictionaries["zh-CN"]["nav.niceList"]).toBe("乖孩子名单");
    expect(dictionaries.hi["nav.niceList"]).toBe("अच्छी सूची");
    expect(dictionaries.ru["board.section"]).not.toMatch(/Nice List/);
    expect(dictionaries["zh-CN"]["board.section"]).not.toMatch(/Nice List/);
    expect(dictionaries.hi["board.section"]).not.toMatch(/Nice List/);
  });

  it("uses locale number and plural forms", () => {
    expect(formatCount("ru", 1234)).toBe("1\u00a0234");
    expect(plural("ru", 1, "letters.waiting")).toBe("1 ждёт");
    expect(plural("ru", 2, "letters.waiting")).toBe("2 ждут");
    expect(plural("ru", 5, "letters.waiting")).toBe("5 ждут");
    expect(plural("hi", 1, "map.letters", { country: "भारत" })).toContain("चिट्ठी");
    expect(plural("en", 2, "map.letters", { country: "India" })).toBe("2 letters in India");
    expect(plural("ru", 1, "map.letters", { country: "Япония" })).toBe("1 письмо, Япония");
    expect(dictionaries.ru["card.fromIn"]).toBe("От {name}, {country}");
    expect(dictionaries.ru["wish.fromIn"]).toBe("От {name}, {country}");
    expect(dictionaries.ru["map.fromIn"]).toBe("От {name}, {country}");
    expect(dictionaries.ru["granted.headlineFrom"]).toBe("Незнакомец, {country}, исполнил моё желание");
    expect(dictionaries.ru["map.previewAria"]).toBe("Письмо, {country}");
  });
});
