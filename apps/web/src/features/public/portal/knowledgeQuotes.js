export const RECENT_QUOTES_STORAGE_KEY = 'tnm_portal_recent_quotes_v1';
const RECENT_HISTORY_LIMIT = 24;

export const QUOTE_DOMAIN_LABELS = Object.freeze({
  vietnam: 'Tư tưởng Việt Nam',
  eastern: 'Triết lý Phương Đông',
  classical: 'Triết học Cổ điển',
  science: 'Khoa học & Khám phá',
  literature: 'Văn học & Nhân văn',
  education: 'Nghệ thuật Giảng dạy',
  leadership: 'Tư duy & Khát vọng',
});

/**
 * Curated wide-spectrum collection of 66 famous quotes on knowledge, books,
 * teaching, curiosity, lifelong learning, and human growth.
 */
export const KNOWLEDGE_QUOTES = Object.freeze([
  // --- Original core quotes preserved verbatim ---
  {
    id: 'lenin-power',
    text: 'Tri thức là sức mạnh.',
    author: 'V.I. Lênin',
    domain: 'leadership',
  },
  {
    id: 'einstein-imagination',
    text: 'Trí tưởng tượng quan trọng hơn kiến thức. Kiến thức là hữu hạn, còn trí tưởng tượng bao trùm cả thế giới.',
    author: 'Albert Einstein',
    domain: 'science',
  },
  {
    id: 'einstein-books',
    text: 'Sách là kho tàng tri thức của nhân loại, và việc đọc sách sẽ giúp bạn khám phá thế giới xung quanh mình.',
    author: 'Albert Einstein',
    domain: 'science',
  },
  {
    id: 'mandela-education',
    text: 'Giáo dục là vũ khí mạnh nhất mà bạn có thể dùng để thay đổi thế giới.',
    author: 'Nelson Mandela',
    domain: 'leadership',
  },
  {
    id: 'franklin-investment',
    text: 'Đầu tư vào tri thức luôn mang lại lợi nhuận cao nhất.',
    author: 'Benjamin Franklin',
    domain: 'leadership',
  },
  {
    id: 'aristotle-roots',
    text: 'Rễ của học vấn thì đắng, nhưng quả của nó thì ngọt.',
    author: 'Aristotle',
    domain: 'classical',
  },
  {
    id: 'ward-great-teacher',
    text: 'Người thầy bình thường chỉ nói, người thầy giỏi biết giải thích, người thầy xuất chúng biết minh họa, người thầy vĩ đại biết truyền cảm hứng.',
    author: 'William Arthur Ward',
    domain: 'education',
  },
  {
    id: 'lenin-study',
    text: 'Học, học nữa, học mãi.',
    author: 'V.I. Lênin',
    domain: 'leadership',
  },

  // --- Việt Nam ---
  {
    id: 'ho-chi-minh-trong-nguoi',
    text: 'Vì lợi ích mười năm thì phải trồng cây, vì lợi ích trăm năm thì phải trồng người.',
    author: 'Chủ tịch Hồ Chí Minh',
    domain: 'vietnam',
  },
  {
    id: 'ho-chi-minh-hoc-suot-doi',
    text: 'Học hỏi là một việc phải tiếp tục suốt đời.',
    author: 'Chủ tịch Hồ Chí Minh',
    domain: 'vietnam',
  },
  {
    id: 'ho-chi-minh-dan-toc',
    text: 'Một dân tộc dốt là một dân tộc yếu.',
    author: 'Chủ tịch Hồ Chí Minh',
    domain: 'vietnam',
  },
  {
    id: 'le-quy-don-phi-tri',
    text: 'Phi nông bất ổn, phi công bất phú, phi thương bất hoạt, phi trí bất hưng.',
    author: 'Lê Quý Đôn',
    domain: 'vietnam',
  },

  // --- Triết lý Phương Đông ---
  {
    id: 'confucius-learn-think',
    text: 'Học mà không suy nghĩ thì mờ mịt; suy nghĩ mà không học thì hiểm nguy.',
    author: 'Khổng Tử',
    domain: 'eastern',
  },
  {
    id: 'confucius-three-walkers',
    text: 'Ba người cùng đi, ắt có người là thầy của ta.',
    author: 'Khổng Tử',
    domain: 'eastern',
  },
  {
    id: 'confucius-true-knowledge',
    text: 'Biết thì nói là biết, không biết thì nói là không biết — ấy mới thực sự là biết.',
    author: 'Khổng Tử',
    domain: 'eastern',
  },
  {
    id: 'lao-tzu-journey',
    text: 'Hành trình vạn dặm luôn bắt đầu từ một bước chân.',
    author: 'Lão Tử',
    domain: 'eastern',
  },
  {
    id: 'xunzi-practice',
    text: 'Không nghe không bằng nghe, nghe không bằng thấy, thấy không bằng biết, biết không bằng làm.',
    author: 'Tuân Tử',
    domain: 'eastern',
  },
  {
    id: 'tagore-child-era',
    text: 'Đừng giới hạn một đứa trẻ trong vốn hiểu biết của riêng bạn, bởi em được sinh ra ở một thời đại khác.',
    author: 'Rabindranath Tagore',
    domain: 'eastern',
  },
  {
    id: 'gandhi-learn-forever',
    text: 'Hãy sống như thể ngày mai bạn sẽ chết. Hãy học như thể bạn sẽ sống mãi mãi.',
    author: 'Mahatma Gandhi',
    domain: 'eastern',
  },

  // --- Triết học Cổ điển Phương Tây ---
  {
    id: 'socrates-wonder',
    text: 'Trí tuệ đích thực bắt đầu từ sự ngạc nhiên trước thế giới.',
    author: 'Socrates',
    domain: 'classical',
  },
  {
    id: 'socrates-humility',
    text: 'Điều duy nhất tôi biết chắc là tôi không biết gì cả.',
    author: 'Socrates',
    domain: 'classical',
  },
  {
    id: 'plato-direction',
    text: 'Hướng đi mà giáo dục khởi đầu cho một con người sẽ định đoạt tương lai cuộc đời họ.',
    author: 'Plato',
    domain: 'classical',
  },
  {
    id: 'plutarch-fire',
    text: 'Tâm trí không phải chiếc bình cần đổ đầy, mà là ngọn lửa cần được thắp sáng.',
    author: 'Plutarch',
    domain: 'classical',
  },
  {
    id: 'seneca-teaching-learning',
    text: 'Khi dạy người khác, chính chúng ta cũng đang học hỏi sâu sắc hơn.',
    author: 'Seneca',
    domain: 'classical',
  },
  {
    id: 'cicero-room-books',
    text: 'Một căn phòng không có sách giống như một cơ thể không có linh hồn.',
    author: 'Marcus Tullius Cicero',
    domain: 'classical',
  },
  {
    id: 'marcus-aurelius-thoughts',
    text: 'Hạnh phúc của đời bạn phụ thuộc vào chất lượng những suy nghĩ của bạn.',
    author: 'Marcus Aurelius',
    domain: 'classical',
  },
  {
    id: 'epictetus-free',
    text: 'Chỉ những người có học thức mới thực sự tự do.',
    author: 'Epictetus',
    domain: 'classical',
  },
  {
    id: 'aristotle-excellence',
    text: 'Sự xuất sắc không phải là một hành động đơn lẻ, mà là một thói quen được rèn luyện mỗi ngày.',
    author: 'Aristotle',
    domain: 'classical',
  },

  // --- Khoa học, Toán học & Sáng chế ---
  {
    id: 'einstein-train-mind',
    text: 'Giáo dục không phải là học thuộc lòng các sự kiện, mà là rèn luyện tâm trí biết cách tư duy.',
    author: 'Albert Einstein',
    domain: 'science',
  },
  {
    id: 'newton-giants',
    text: 'Nếu tôi nhìn xa hơn người khác, đó là bởi tôi được đứng trên vai những người khổng lồ.',
    author: 'Isaac Newton',
    domain: 'science',
  },
  {
    id: 'marie-curie-understand',
    text: 'Trong cuộc sống không có gì đáng sợ, chỉ có những điều cần được thấu hiểu. Hãy hiểu nhiều hơn để bớt sợ hãi đi.',
    author: 'Marie Curie',
    domain: 'science',
  },
  {
    id: 'galileo-discover-within',
    text: 'Bạn không thể dạy một ai đó bất cứ điều gì; bạn chỉ có thể giúp họ tự khám phá ra nó bên trong chính mình.',
    author: 'Galileo Galilei',
    domain: 'science',
  },
  {
    id: 'da-vinci-never-exhausts',
    text: 'Học hỏi không bao giờ làm tâm trí kiệt sức.',
    author: 'Leonardo da Vinci',
    domain: 'science',
  },
  {
    id: 'edison-perspiration',
    text: 'Thiên tài chỉ có một phần trăm là cảm hứng và chín mươi chín phần trăm là mồ hôi nỗ lực.',
    author: 'Thomas Edison',
    domain: 'science',
  },
  {
    id: 'pasteur-prepared-mind',
    text: 'Cơ hội chỉ mỉm cười với những tâm trí đã được chuẩn bị sẵn sàng.',
    author: 'Louis Pasteur',
    domain: 'science',
  },
  {
    id: 'hawking-adapt',
    text: 'Trí tuệ là khả năng thích nghi trước sự thay đổi.',
    author: 'Stephen Hawking',
    domain: 'science',
  },
  {
    id: 'sagan-incredible',
    text: 'Ở đâu đó ngoài kia, một điều kỳ diệu vẫn đang chờ được khám phá.',
    author: 'Carl Sagan',
    domain: 'science',
  },
  {
    id: 'feynman-study-hard',
    text: 'Hãy say mê học thật sâu điều khiến bạn hứng thú theo cách độc đáo nhất của riêng mình.',
    author: 'Richard Feynman',
    domain: 'science',
  },
  {
    id: 'tesla-future',
    text: 'Hiện tại thuộc về họ; nhưng tương lai — điều tôi thực sự cống hiến cả đời — thuộc về chúng ta.',
    author: 'Nikola Tesla',
    domain: 'science',
  },
  {
    id: 'darwin-adaptable',
    text: 'Không phải loài mạnh nhất hay thông minh nhất sẽ tồn tại, mà là loài biết thích nghi tốt nhất với thay đổi.',
    author: 'Charles Darwin',
    domain: 'science',
  },
  {
    id: 'bacon-reading-writing',
    text: 'Đọc sách tạo nên con người đầy đủ, bàn luận tạo nên người nhanh nhạy, và viết lách tạo nên người chính xác.',
    author: 'Francis Bacon',
    domain: 'science',
  },
  {
    id: 'turing-unimaginable',
    text: 'Đôi khi chính những con người không ai ngờ tới lại làm nên những điều không ai có thể tưởng tượng.',
    author: 'Alan Turing',
    domain: 'science',
  },

  // --- Văn học, Triết lý & Nhân văn ---
  {
    id: 'hugo-school-door',
    text: 'Người mở một cánh cửa trường học là người đóng lại một cánh cửa nhà tù.',
    author: 'Victor Hugo',
    domain: 'literature',
  },
  {
    id: 'hemingway-loyal-friend',
    text: 'Không có người bạn nào trung thành như một cuốn sách.',
    author: 'Ernest Hemingway',
    domain: 'literature',
  },
  {
    id: 'gorky-love-books',
    text: 'Hãy yêu sách, nó là nguồn kiến thức — chỉ có kiến thức mới là con đường sống.',
    author: 'Maxim Gorky',
    domain: 'literature',
  },
  {
    id: 'goethe-apply-do',
    text: 'Biết thôi chưa đủ, ta phải vận dụng. Muốn thôi chưa đủ, ta phải hành động.',
    author: 'Johann Wolfgang von Goethe',
    domain: 'literature',
  },
  {
    id: 'descartes-finest-minds',
    text: 'Đọc những cuốn sách hay giống như trò chuyện với những bộ óc tuyệt vời nhất của các thế kỷ đã qua.',
    author: 'René Descartes',
    domain: 'literature',
  },
  {
    id: 'voltaire-questions',
    text: 'Hãy đánh giá một con người qua những câu hỏi họ đặt ra hơn là qua những câu trả lời.',
    author: 'Voltaire',
    domain: 'literature',
  },
  {
    id: 'montaigne-well-made',
    text: 'Một cái đầu được rèn giũa tư duy tốt hơn hẳn một cái đầu chỉ chất đầy kiến thức.',
    author: 'Michel de Montaigne',
    domain: 'literature',
  },
  {
    id: 'borges-library-paradise',
    text: 'Tôi luôn hình dung thiên đường sẽ mang dáng dấp của một thư viện.',
    author: 'Jorge Luis Borges',
    domain: 'literature',
  },
  {
    id: 'twain-getting-started',
    text: 'Bí quyết để tiến về phía trước chính là hãy bắt đầu.',
    author: 'Mark Twain',
    domain: 'literature',
  },
  {
    id: 'emerson-respect-pupil',
    text: 'Bí mật lớn nhất của giáo dục nằm ở sự tôn trọng người học.',
    author: 'Ralph Waldo Emerson',
    domain: 'education',
  },
  {
    id: 'keller-tolerance',
    text: 'Kết quả cao đẹp nhất của giáo dục là lòng bao dung và thấu hiểu.',
    author: 'Helen Keller',
    domain: 'literature',
  },
  {
    id: 'angelou-do-better',
    text: 'Khi bạn hiểu biết tốt hơn, hãy hành động tốt đẹp hơn.',
    author: 'Maya Angelou',
    domain: 'literature',
  },

  // --- Giáo dục & Nghệ thuật Truyền đạt ---
  {
    id: 'franklin-involve-me',
    text: 'Nói cho tôi nghe, tôi sẽ quên. Dạy cho tôi, tôi có thể nhớ. Để tôi cùng tham gia, tôi sẽ thấu hiểu.',
    author: 'Benjamin Franklin',
    domain: 'education',
  },
  {
    id: 'dewey-education-life',
    text: 'Giáo dục không phải là sự chuẩn bị cho cuộc sống; giáo dục chính là cuộc sống.',
    author: 'John Dewey',
    domain: 'education',
  },
  {
    id: 'montessori-help-self',
    text: 'Đừng bao giờ làm giúp trẻ một việc mà trẻ cảm thấy mình có thể tự làm được.',
    author: 'Maria Montessori',
    domain: 'education',
  },
  {
    id: 'freire-change-people',
    text: 'Giáo dục không trực tiếp thay đổi thế giới; giáo dục thay đổi những con người sẽ làm thay đổi thế giới.',
    author: 'Paulo Freire',
    domain: 'education',
  },
  {
    id: 'malala-one-teacher',
    text: 'Một đứa trẻ, một người thầy, một cuốn sách và một cây bút có thể thay đổi cả thế giới.',
    author: 'Malala Yousafzai',
    domain: 'education',
  },
  {
    id: 'piaget-create-new',
    text: 'Mục tiêu chính của giáo dục là tạo ra những con người đủ khả năng sáng tạo điều mới mẻ, chứ không chỉ lặp lại quá khứ.',
    author: 'Jean Piaget',
    domain: 'education',
  },
  {
    id: 'cs-lewis-irrigate',
    text: 'Nhiệm vụ của nhà giáo dục không phải là phát quang rừng rậm, mà là tưới mát những sa mạc.',
    author: 'C.S. Lewis',
    domain: 'education',
  },
  {
    id: 'bill-gates-teacher',
    text: 'Công nghệ chỉ là công cụ. Để khơi gợi hứng thú và đồng hành cùng học sinh, người thầy vẫn là yếu tố quan trọng nhất.',
    author: 'Bill Gates',
    domain: 'education',
  },

  // --- Tư duy, Khát vọng & Học tập Suốt đời ---
  {
    id: 'mlk-intelligence-character',
    text: 'Trí tuệ đi cùng nhân cách — đó mới chính là mục đích thực sự của giáo dục chân chính.',
    author: 'Martin Luther King Jr.',
    domain: 'leadership',
  },
  {
    id: 'henry-ford-stay-young',
    text: 'Bất kỳ ai ngừng học hỏi đều đã già, dù ở tuổi hai mươi hay tám mươi. Ai không ngừng học hỏi sẽ mãi giữ được tuổi trẻ.',
    author: 'Henry Ford',
    domain: 'leadership',
  },
  {
    id: 'toffler-21st-century',
    text: 'Người mù chữ của thế kỷ 21 không phải người không biết đọc viết, mà là người không biết học, bỏ cái cũ và học lại cái mới.',
    author: 'Alvin Toffler',
    domain: 'leadership',
  },
  {
    id: 'bb-king-nobody-takes',
    text: 'Điều tuyệt vời nhất của học tập là không một ai có thể tước đoạt nó khỏi bạn.',
    author: 'B.B. King',
    domain: 'leadership',
  },
  {
    id: 'bruce-lee-ten-thousand',
    text: 'Tôi không sợ người luyện một vạn cú đá một lần, tôi chỉ sợ người kiên trì luyện một cú đá một vạn lần.',
    author: 'Lý Tiểu Long',
    domain: 'leadership',
  },
  {
    id: 'buffett-invest-self',
    text: 'Hãy đầu tư nhiều nhất có thể vào chính bản thân bạn; bạn chính là tài sản giá trị nhất của đời mình.',
    author: 'Warren Buffett',
    domain: 'leadership',
  },
  {
    id: 'drucker-create-future',
    text: 'Cách tốt nhất để dự đoán tương lai là tự tay kiến tạo nên nó.',
    author: 'Peter Drucker',
    domain: 'leadership',
  },
  {
    id: 'jobs-stay-hungry',
    text: 'Hãy luôn khát khao, hãy cứ dại khờ.',
    author: 'Steve Jobs',
    domain: 'leadership',
  },
]);

export function findKnowledgeQuoteById(id) {
  if (!id) return null;
  return KNOWLEDGE_QUOTES.find((quote) => quote.id === id) || null;
}

/**
 * Picks a random quote about knowledge from the curated pool.
 * Supports passing a single excluded quote ID string OR an iterable/array of recent IDs
 * so consecutive landings or replays always surface fresh wisdom.
 */
export function pickRandomKnowledgeQuote(excludeIds, rng = Math.random) {
  const excludedSet = new Set();
  if (typeof excludeIds === 'string' && excludeIds) {
    excludedSet.add(excludeIds);
  } else if (excludeIds && typeof excludeIds[Symbol.iterator] === 'function') {
    for (const id of excludeIds) {
      if (typeof id === 'string' && id) excludedSet.add(id);
    }
  }

  let candidates =
    excludedSet.size > 0 && KNOWLEDGE_QUOTES.length > 1
      ? KNOWLEDGE_QUOTES.filter((quote) => !excludedSet.has(quote.id))
      : KNOWLEDGE_QUOTES;

  if (candidates.length === 0) {
    // If all quotes were recently seen, only exclude the single most recent quote
    const lastId = Array.from(excludedSet).pop();
    candidates =
      lastId && KNOWLEDGE_QUOTES.length > 1
        ? KNOWLEDGE_QUOTES.filter((quote) => quote.id !== lastId)
        : KNOWLEDGE_QUOTES;
  }

  const raw = rng();
  const normalized = Number.isFinite(raw)
    ? Math.min(0.999999, Math.max(0, raw))
    : 0;
  const index = Math.floor(normalized * candidates.length);
  return candidates[index] ?? KNOWLEDGE_QUOTES[0];
}

function readRecentIds(storage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_QUOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item) => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeRecentIds(storage, ids) {
  if (!storage) return;
  try {
    storage.setItem(RECENT_QUOTES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore private-mode / quota errors cleanly
  }
}

/**
 * Selects a fresh quote while persisting a rolling recent-history buffer in sessionStorage
 * so navigating across the 3 landing pages or replaying delivers wide variety with zero repeats.
 */
export function pickNextLandingQuote(
  { preferredId = null, excludeId = null, storage, rng = Math.random } = {}
) {
  const explicit = findKnowledgeQuoteById(preferredId);
  if (explicit) return explicit;

  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;

  const recentIds = readRecentIds(store);
  const excludeList = excludeId ? [...recentIds, excludeId] : recentIds;
  const chosen = pickRandomKnowledgeQuote(excludeList, rng);

  const nextRecent = [...recentIds.filter((id) => id !== chosen.id), chosen.id].slice(
    -Math.min(RECENT_HISTORY_LIMIT, KNOWLEDGE_QUOTES.length - 1)
  );
  writeRecentIds(store, nextRecent);

  return chosen;
}
