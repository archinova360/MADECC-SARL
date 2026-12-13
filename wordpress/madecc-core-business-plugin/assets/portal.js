(function () {
  var widgets = document.querySelectorAll('.madecc-calc-widget');
  widgets.forEach(function (w) {
    var city = w.querySelector('.mdcc-calc-city');
    var area = w.querySelector('.mdcc-calc-area');
    var tier = w.querySelector('.mdcc-calc-tier');
    var out = w.querySelector('.mdcc-calc-output');
    if (!city || !area || !tier || !out) return;

    function recalc() {
      var m = parseFloat(city.value || '1');
      var a = Math.max(20, parseFloat(area.value || '180') || 180);
      var r = parseFloat(tier.value || '275000');
      var expected = Math.round(m * a * r);
      var low = Math.round(expected * 0.88);
      var high = Math.round(expected * 1.12);
      out.textContent = low.toLocaleString() + ' – ' + high.toLocaleString() + ' XAF';
    }
    city.addEventListener('change', recalc);
    area.addEventListener('input', recalc);
    tier.addEventListener('change', recalc);
    recalc();
  });
})();
