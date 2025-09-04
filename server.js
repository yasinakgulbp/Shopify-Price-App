// Shopify Karşılaştırma Fiyatı Güncelleyici
const express = require('express');
const path = require('path');
const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));

const app = express();
const PORT = 3000;

// ⚠️ Bu bilgileri kendi Shopify store'unla değiştir
const SHOP_DOMAIN = 'fac55d-f3.myshopify.com';
const ACCESS_TOKEN = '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';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json());
app.use(express.static('public'));

// Ana sayfa - ürün listesi
app.get('/', async (req, res) => {
  try {
    console.log('🔍 Ürünler getiriliyor...');
    
    const response = await fetch(`https://${SHOP_DOMAIN}/admin/api/2023-10/products.json?limit=50`, {
      method: 'GET',
      headers: {
        'X-Shopify-Access-Token': ACCESS_TOKEN,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP Hatası: ${response.status}`);
    }

    const data = await response.json();
    
    // Ürünleri işle
    const products = data.products.map(product => {
      const avgPrice = product.variants.length > 0 ? 
        product.variants.reduce((sum, v) => sum + parseFloat(v.price), 0) / product.variants.length : 0;
      
      const discountedVariants = product.variants.filter(v => v.compare_at_price).length;
      
      // Ortalama indirim oranını hesapla
      let avgDiscount = 0;
      if (discountedVariants > 0) {
        const totalDiscount = product.variants
          .filter(v => v.compare_at_price)
          .reduce((sum, v) => {
            const discount = ((parseFloat(v.compare_at_price) - parseFloat(v.price)) / parseFloat(v.compare_at_price)) * 100;
            return sum + discount;
          }, 0);
        avgDiscount = Math.round(totalDiscount / discountedVariants);
      }
      
      return {
        id: product.id,
        title: product.title,
        handle: product.handle,
        image: product.images && product.images[0] ? product.images[0].src : null,
        variantCount: product.variants.length,
        avgPrice: avgPrice,
        discountedVariants: discountedVariants,
        avgDiscount: avgDiscount,
        status: product.status
      };
    });

    res.render('home', { 
      products: products,
      shopDomain: SHOP_DOMAIN.replace('.myshopify.com', ''),
      totalProducts: products.length
    });
    
  } catch (error) {
    console.error('❌ Hata:', error.message);
    res.render('error', { 
      error: error.message,
      suggestion: 'Shopify bağlantı ayarlarını kontrol et'
    });
  }
});

// Ürün detay sayfası
app.get('/product/:id', async (req, res) => {
  try {
    const productId = req.params.id;
    
    console.log(`🔍 Ürün detayları getiriliyor: ${productId}`);
    
    const response = await fetch(`https://${SHOP_DOMAIN}/admin/api/2023-10/products/${productId}.json`, {
      method: 'GET',
      headers: {
        'X-Shopify-Access-Token': ACCESS_TOKEN,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`Ürün bulunamadı (${response.status})`);
    }

    const data = await response.json();
    const product = data.product;
    
    const productData = {
      id: product.id,
      title: product.title,
      handle: product.handle,
      image: product.images && product.images[0] ? product.images[0].src : null,
      variants: product.variants.map(variant => ({
        id: variant.id,
        title: variant.title,
        price: parseFloat(variant.price),
        compareAtPrice: variant.compare_at_price ? parseFloat(variant.compare_at_price) : null,
        inventory: variant.inventory_quantity,
        currentDiscount: variant.compare_at_price && variant.price ? 
          Math.round(((parseFloat(variant.compare_at_price) - parseFloat(variant.price)) / parseFloat(variant.compare_at_price)) * 100) : 0
      }))
    };

    res.render('product', { 
      product: productData,
      shopDomain: SHOP_DOMAIN.replace('.myshopify.com', '')
    });
    
  } catch (error) {
    console.error('❌ Hata:', error.message);
    res.render('error', { 
      error: error.message,
      suggestion: 'Ürün ID\'sini kontrol et'
    });
  }
});

// Karşılaştırma fiyatlarını güncelle
app.post('/update/:id', async (req, res) => {
  try {
    const productId = req.params.id;
    const { discountPercent } = req.body;
    
    // 🛡️ Güvenlik kontrolleri
    if (!discountPercent || discountPercent < 10 || discountPercent > 80) {
      return res.status(400).json({ 
        success: false, 
        error: 'İndirim oranı 10-80 arasında olmalıdır' 
      });
    }

    if (discountPercent > 70) {
      return res.status(400).json({ 
        success: false, 
        error: '%70+ indirim çok riskli! Lütfen daha düşük bir oran seçin.' 
      });
    }

    console.log(`🔄 Ürün ${productId}'de %${discountPercent} indirim uygulanıyor...`);
    
    // Ürün bilgilerini al
    const getResponse = await fetch(`https://${SHOP_DOMAIN}/admin/api/2023-10/products/${productId}.json`, {
      method: 'GET',
      headers: {
        'X-Shopify-Access-Token': ACCESS_TOKEN,
        'Content-Type': 'application/json'
      }
    });

    if (!getResponse.ok) {
      throw new Error('Ürün bilgileri alınamadı');
    }

    const data = await getResponse.json();
    const product = data.product;
    
    if (!product || !product.variants || product.variants.length === 0) {
      throw new Error('Geçersiz ürün verisi');
    }
    
    // Karşılaştırma fiyatlarını hesapla
    const updatedVariants = product.variants.map(variant => {
      const currentPrice = parseFloat(variant.price);
      
      if (!currentPrice || currentPrice <= 0) {
        throw new Error(`Geçersiz fiyat: ${variant.title}`);
      }
      
      const compareAtPrice = Math.round((currentPrice / (1 - discountPercent / 100)) * 100) / 100;
      
      return {
        id: variant.id,
        compare_at_price: compareAtPrice.toFixed(2)
      };
    });
    
    // Shopify'da güncelle
    const updateData = {
      product: {
        id: product.id,
        variants: updatedVariants
      }
    };
    
    const updateResponse = await fetch(`https://${SHOP_DOMAIN}/admin/api/2023-10/products/${productId}.json`, {
      method: 'PUT',
      headers: {
        'X-Shopify-Access-Token': ACCESS_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(updateData)
    });

    if (!updateResponse.ok) {
      const errorData = await updateResponse.json();
      throw new Error(`Shopify hatası: ${errorData.errors || 'Bilinmeyen hata'}`);
    }

    console.log(`✅ Başarılı! Ürün ${productId} güncellendi`);
    
    res.json({ 
      success: true, 
      message: `✅ %${discountPercent} indirim uygulandı! (${updatedVariants.length} varyant)`
    });
    
  } catch (error) {
    console.error('❌ Güncelleme hatası:', error.message);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Karşılaştırma fiyatlarını temizle
app.post('/clear/:id', async (req, res) => {
  try {
    const productId = req.params.id;
    
    console.log(`🧹 Ürün ${productId} karşılaştırma fiyatları temizleniyor...`);
    
    // Ürün bilgilerini al
    const getResponse = await fetch(`https://${SHOP_DOMAIN}/admin/api/2023-10/products/${productId}.json`, {
      method: 'GET',
      headers: {
        'X-Shopify-Access-Token': ACCESS_TOKEN,
        'Content-Type': 'application/json'
      }
    });

    const data = await getResponse.json();
    const product = data.product;
    
    // Tüm karşılaştırma fiyatlarını null yap
    const updatedVariants = product.variants.map(variant => ({
      id: variant.id,
      compare_at_price: null
    }));
    
    const updateData = {
      product: {
        id: product.id,
        variants: updatedVariants
      }
    };
    
    const updateResponse = await fetch(`https://${SHOP_DOMAIN}/admin/api/2023-10/products/${productId}.json`, {
      method: 'PUT',
      headers: {
        'X-Shopify-Access-Token': ACCESS_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(updateData)
    });

    if (!updateResponse.ok) {
      throw new Error('Temizleme başarısız');
    }

    console.log(`✅ Temizlendi! Ürün ${productId}`);
    
    res.json({ 
      success: true, 
      message: '✅ Karşılaştırma fiyatları temizlendi!' 
    });
    
  } catch (error) {
    console.error('❌ Temizleme hatası:', error.message);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

app.listen(PORT, () => {
  console.log('🚀 Shopify Karşılaştırma Fiyatı Güncelleyici başlatıldı!');
  console.log(`🌐 Tarayıcıda aç: http://localhost:${PORT}`);
  console.log(`📊 Store: ${SHOP_DOMAIN.replace('.myshopify.com', '')}`);
  console.log('⚡ Tüm ürünleri güvenle güncelleyebilirsiniz!\n');
});